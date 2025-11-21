import { getMatomoConnection, getClickHouseClient } from './db.js';
import { MatomoVisit, MatomoActionLookup, MatomoAction, RybbitEvent, ImportConfig } from './types.js';
import {
    mapReferrerType,
    mapDeviceType,
    parseScreenResolution,
    parseUrl,
    buildUrlFromAction,
    generateSessionId,
    generateUserId,
    normalizeBrowser,
    normalizeOS,
    normalizeCountryCode,
    buildUtmParams,
    formatTimestampForClickHouse,
    binaryIPToString,
} from './transformers.js';
import { enrichIPs } from './ipEnrichment.js';
import { RowDataPacket } from 'mysql2';

/**
 * Import visits and all their associated actions from Matomo
 * Each visit generates multiple events (one per action) in chronological order
 */
export async function importVisits(
    matomoSiteId: number,
    rybbitSiteId: number,
    config: ImportConfig,
    onProgress?: (processed: number, total: number) => void
): Promise<void> {
    const matomo = await getMatomoConnection();
    const clickhouse = getClickHouseClient();

    console.log(`\n📊 Importing visits and actions for Matomo site ${matomoSiteId} -> Rybbit site ${rybbitSiteId}`);

    // Build action lookup cache for all actions (URLs, titles, etc.)
    console.log('Building action lookup cache...');
    const actionLookup = await buildActionLookup(matomo);
    console.log(`✓ Cached ${actionLookup.size} actions`);

    // Count total visits
    let countQuery = `
    SELECT COUNT(*) as total
    FROM matomo_log_visit
    WHERE idsite = ?
  `;
    const countParams: any[] = [matomoSiteId];

    if (config.startDate) {
        countQuery += ' AND visit_first_action_time >= ?';
        countParams.push(config.startDate);
    }
    if (config.endDate) {
        countQuery += ' AND visit_first_action_time <= ?';
        countParams.push(config.endDate);
    }

    const [countResult] = await matomo.query(countQuery, countParams) as RowDataPacket[];
    const totalVisits = countResult[0].total;
    console.log(`Total visits to import: ${totalVisits.toLocaleString()}`);

    // Process in batches
    let offset = 0;
    let processed = 0;
    const batchSize = config.batchSize;

    while (offset < totalVisits) {
        // Query batch of visits with entry/exit URL data
        let query = `
      SELECT 
        v.idvisit,
        v.idsite,
        v.idvisitor,
        v.user_id,
        v.visit_first_action_time,
        v.visit_last_action_time,
        v.visit_total_time,
        v.visit_total_actions,
        v.visit_entry_idaction_url,
        v.visit_exit_idaction_url,
        v.referer_type,
        v.referer_url,
        v.location_country,
        v.location_region,
        v.location_city,
        v.location_ip,
        v.location_latitude,
        v.location_longitude,
        v.config_browser_name,
        v.config_browser_version,
        v.config_os,
        v.config_os_version,
        v.config_device_type,
        v.config_resolution,
        v.location_browser_lang,
        v.referer_keyword,
        v.custom_dimension_1,
        v.custom_dimension_2,
        v.custom_dimension_3,
        v.custom_dimension_4,
        v.custom_dimension_5
      FROM matomo_log_visit v
      WHERE v.idsite = ?
    `;
        const queryParams: any[] = [matomoSiteId];

        if (config.startDate) {
            query += ' AND v.visit_first_action_time >= ?';
            queryParams.push(config.startDate);
        }
        if (config.endDate) {
            query += ' AND v.visit_first_action_time <= ?';
            queryParams.push(config.endDate);
        }

        query += ' ORDER BY v.visit_first_action_time LIMIT ? OFFSET ?';
        queryParams.push(batchSize, offset);

        const [visits] = await matomo.query(query, queryParams) as RowDataPacket[];
        const visitArray = visits as any[];

        if (visitArray.length === 0) {
            break;
        }

        // For each visit, fetch all associated actions and transform to events
        const allEvents: RybbitEvent[] = [];

        for (const visit of visitArray) {
            const visitEvents = await transformVisitWithActionsToEvents(
                visit as MatomoVisit,
                rybbitSiteId,
                matomo,
                actionLookup
            );
            allEvents.push(...visitEvents);
        }

        // Enrich IPs with abuse scores before inserting
        if (allEvents.length > 0) {
            // Get unique IPs from events
            const uniqueIPs = [...new Set(allEvents.map(e => e.ip).filter(ip => ip))];

            if (uniqueIPs.length > 0) {
                const ipEnrichments = await enrichIPs(uniqueIPs as string[]);

                // Apply enrichment data to events
                for (const event of allEvents) {
                    if (event.ip) {
                        const enrichment = ipEnrichments.get(event.ip);
                        if (enrichment) {
                            event.timezone = enrichment.timezone || event.timezone;
                            event.company = enrichment.company;
                            event.company_domain = enrichment.company_domain;
                            event.company_type = enrichment.company_type;
                            event.company_abuse_score = enrichment.company_abuse_score;
                            event.asn = enrichment.asn;
                            event.asn_org = enrichment.asn_org;
                            event.asn_domain = enrichment.asn_domain;
                            event.asn_type = enrichment.asn_type;
                            event.asn_abuse_score = enrichment.asn_abuse_score;
                            event.vpn = enrichment.vpn;
                            event.crawler = enrichment.crawler;
                            event.datacenter = enrichment.datacenter;
                            event.is_proxy = enrichment.is_proxy;
                            event.is_tor = enrichment.is_tor;
                            event.is_satellite = enrichment.is_satellite;
                        }
                    }
                }
            }

            console.log(allEvents)

            // Bulk insert into ClickHouse
            await clickhouse.insert({
                table: 'events',
                values: allEvents,
                format: 'JSONEachRow',
            });
        }

        processed += visits.length;
        offset += batchSize;

        if (onProgress) {
            onProgress(processed, totalVisits);
        }

        console.log(`Processed ${processed.toLocaleString()} / ${totalVisits.toLocaleString()} visits (${allEvents.length} events)`);
    }

    console.log(`✓ Completed importing ${processed.toLocaleString()} visits`);
}

/**
 * Build a lookup map for action IDs -> URLs/titles
 */
async function buildActionLookup(matomo: any): Promise<Map<number, MatomoActionLookup>> {
    const lookupMap = new Map<number, MatomoActionLookup>();

    // Query all actions (this might be large, consider batching for huge databases)
    const [actions] = await matomo.query(`
    SELECT idaction, name, type, hash, url_prefix
    FROM matomo_log_action
  `) as RowDataPacket[];

    for (const action of actions as any[]) {
        lookupMap.set(action.idaction, action as MatomoActionLookup);
    }

    return lookupMap;
}

/**
 * Transform a Matomo visit and all its actions into Rybbit events
 * Fetches all log_link_visit_action rows for this visit and creates events in chronological order
 */
async function transformVisitWithActionsToEvents(
    visit: MatomoVisit,
    rybbitSiteId: number,
    matomo: any,
    actionLookup: Map<number, MatomoActionLookup>
): Promise<RybbitEvent[]> {
    const sessionId = generateSessionId(visit.idvisit, visit.idsite);
    const userId = generateUserId(visit.idvisitor, visit.user_id);

    // Fetch all actions for this visit, ordered by server_time (chronological order)
    const [actions] = await matomo.query(`
        SELECT 
            idlink_va,
            idaction_url,
            idaction_name,
            server_time,
            time_spent_ref_action
        FROM matomo_log_link_visit_action
        WHERE idvisit = ?
        ORDER BY server_time ASC
    `, [visit.idvisit]) as RowDataPacket[];

    const actionArray = actions as any[];
    const events: RybbitEvent[] = [];

    // Common visit metadata used for all events in this session
    const resolution = parseScreenResolution(visit.config_resolution);
    const utmParams = buildUtmParams(visit);

    // Determine referrer and channel from visit data
    const referrer = visit.referer_name || visit.referer_url || '';
    const channel = mapReferrerType(
        visit.referer_type || 1,
        visit.referer_name,
        visit.referer_url
    );

    // Convert each action to an event
    for (const action of actionArray) {
        const actionData = action as MatomoAction;

        // Get page title from idaction_name and decode UTF-8
        const titleAction = actionData.idaction_name
            ? actionLookup.get(actionData.idaction_name)
            : null;
        const pageTitle = titleAction?.name ? decodeURIComponent(titleAction.name) : '';

        // Get URL from idaction_url and build with url_prefix
        const urlAction = actionData.idaction_url
            ? actionLookup.get(actionData.idaction_url)
            : null;

        let hostname = '';
        let pathname = '';
        let querystring = '';
        let urlParameters: Record<string, string> = {};

        if (urlAction) {
            const fullUrl = buildUrlFromAction(urlAction.name, urlAction.url_prefix);
            const urlParts = parseUrl(fullUrl);
            hostname = urlParts.hostname;
            pathname = urlParts.pathname;
            querystring = urlParts.querystring;
            urlParameters = urlParts.url_parameters;
        }

        // Merge UTM params with URL params
        const allParams = { ...urlParameters, ...utmParams };

        // Build custom props from custom variables and dimensions
        const props: Record<string, any> = {};

        const country = normalizeCountryCode(visit.location_country);
        const region = `${country}${visit.location_region ? '-' + visit.location_region.toUpperCase() : ''}`;

        const event: RybbitEvent = {
            site_id: rybbitSiteId,
            timestamp: formatTimestampForClickHouse(actionData.server_time),
            session_id: sessionId,
            user_id: userId,
            hostname: hostname,
            pathname: pathname,
            querystring: querystring,
            url_parameters: allParams,
            page_title: pageTitle,
            referrer: referrer,
            channel: channel,
            browser: normalizeBrowser(visit.config_browser_name),
            browser_version: visit.config_browser_version || '',
            operating_system: normalizeOS(visit.config_os),
            operating_system_version: visit.config_os_version || '',
            language: visit.location_browser_lang || '',
            country: country,
            region: region,
            city: visit.location_city ? decodeURIComponent(visit.location_city) : '',
            lat: parseFloat(visit.location_latitude as unknown as string) || 0,
            lon: parseFloat(visit.location_longitude as unknown as string) || 0,
            screen_width: resolution.width,
            screen_height: resolution.height,
            device_type: mapDeviceType(visit.config_device_type || 0),
            type: 'pageview',
            event_name: '',
            props: props,
            timezone: '',
            ip: binaryIPToString(visit.location_ip || Buffer.from([])),
        };

        console.log('Event:', event);

        events.push(event);
    }

    return events;
}
