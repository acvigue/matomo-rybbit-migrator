import { getMatomoConnection, getClickHouseClient } from './db.js';
import { MatomoAction, MatomoActionLookup, RybbitEvent, ImportConfig } from './types.js';
import {
    parseUrl,
    generateSessionId,
    buildEventName,
    buildProps,
    determineEventType,
    formatTimestampForClickHouse,
} from './transformers.js';
import { RowDataPacket } from 'mysql2';

/**
 * Import actions from Matomo as events in Rybbit
 * This handles pageviews, custom events, downloads, and outlinks
 */
export async function importActions(
    matomoSiteId: number,
    rybbitSiteId: number,
    config: ImportConfig,
    onProgress?: (processed: number, total: number) => void
): Promise<void> {
    const matomo = await getMatomoConnection();
    const clickhouse = getClickHouseClient();

    console.log(`\n📊 Importing actions for Matomo site ${matomoSiteId} -> Rybbit site ${rybbitSiteId}`);

    // Build action lookup cache
    console.log('Building action lookup cache...');
    const actionLookup = await buildActionLookup(matomo);
    console.log(`✓ Cached ${actionLookup.size} actions`);

    // Get visit metadata to enrich events
    console.log('Building visit metadata cache...');
    const visitMetadata = await buildVisitMetadata(matomo, matomoSiteId, config);
    console.log(`✓ Cached ${visitMetadata.size} visits`);

    // Count total actions
    let countQuery = `
    SELECT COUNT(*) as total
    FROM matomo_log_link_visit_action a
    INNER JOIN matomo_log_visit v ON a.idvisit = v.idvisit
    WHERE a.idsite = ?
  `;
    const countParams: any[] = [matomoSiteId];

    if (config.startDate) {
        countQuery += ' AND a.server_time >= ?';
        countParams.push(config.startDate);
    }
    if (config.endDate) {
        countQuery += ' AND a.server_time <= ?';
        countParams.push(config.endDate);
    }

    const [countResult] = await matomo.query(countQuery, countParams) as RowDataPacket[];
    const totalActions = countResult[0].total;
    console.log(`Total actions to import: ${totalActions.toLocaleString()}`);

    // Process in batches
    let offset = 0;
    let processed = 0;
    const batchSize = config.batchSize;

    while (offset < totalActions) {
        // Query batch of actions
        let query = `
      SELECT 
        a.idlink_va,
        a.idsite,
        a.idvisit,
        a.idvisitor,
        a.idaction_url,
        a.idaction_url_ref,
        a.idaction_name,
        a.idaction_event_category,
        a.idaction_event_action,
        a.idaction_event_name,
        a.server_time,
        a.time_spent_ref_action,
        a.custom_float,
        a.custom_var_k1,
        a.custom_var_v1,
        a.custom_var_k2,
        a.custom_var_v2,
        a.custom_var_k3,
        a.custom_var_v3,
        a.custom_var_k4,
        a.custom_var_v4,
        a.custom_var_k5,
        a.custom_var_v5,
        a.custom_dimension_1,
        a.custom_dimension_2,
        a.custom_dimension_3,
        a.custom_dimension_4,
        a.custom_dimension_5
      FROM matomo_log_link_visit_action a
      INNER JOIN matomo_log_visit v ON a.idvisit = v.idvisit
      WHERE a.idsite = ?
    `;
        const queryParams: any[] = [matomoSiteId];

        if (config.startDate) {
            query += ' AND a.server_time >= ?';
            queryParams.push(config.startDate);
        }
        if (config.endDate) {
            query += ' AND a.server_time <= ?';
            queryParams.push(config.endDate);
        }

        query += ' ORDER BY a.server_time LIMIT ? OFFSET ?';
        queryParams.push(batchSize, offset);

        const [actions] = await matomo.query(query, queryParams) as RowDataPacket[];

        if (actions.length === 0) {
            break;
        }

        // Transform actions to Rybbit events
        const events: RybbitEvent[] = [];
        for (const action of actions as any[]) {
            const event = transformActionToEvent(
                action as any,
                rybbitSiteId,
                actionLookup,
                visitMetadata
            );
            if (event) {
                events.push(event);
            }
        }

        // Bulk insert into ClickHouse
        if (events.length > 0) {
            await clickhouse.insert({
                table: 'events',
                values: events,
                format: 'JSONEachRow',
            });
        }

        processed += actions.length;
        offset += batchSize;

        if (onProgress) {
            onProgress(processed, totalActions);
        }

        console.log(`Processed ${processed.toLocaleString()} / ${totalActions.toLocaleString()} actions`);
    }

    console.log(`✓ Completed importing ${processed.toLocaleString()} actions`);
}

/**
 * Build a lookup map for action IDs -> URLs/titles
 */
async function buildActionLookup(matomo: any): Promise<Map<number, MatomoActionLookup>> {
    const lookupMap = new Map<number, MatomoActionLookup>();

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
 * Build visit metadata for enriching events
 */
interface VisitMetadata {
    idvisit: number;
    browser: string;
    browser_version: string;
    os: string;
    os_version: string;
    device_type: number;
    country: string;
    region: string;
    city: string;
    lat: number;
    lon: number;
    language: string;
    screen_width: number;
    screen_height: number;
    channel: string;
    referrer: string;
}

async function buildVisitMetadata(
    matomo: any,
    matomoSiteId: number,
    config: ImportConfig
): Promise<Map<number, VisitMetadata>> {
    const metadataMap = new Map<number, VisitMetadata>();

    let query = `
    SELECT 
      idvisit,
      config_browser_name as browser,
      config_browser_version as browser_version,
      config_os as os,
      config_os_version as os_version,
      config_device_type as device_type,
      location_country as country,
      location_region as region,
      location_city as city,
      location_latitude as lat,
      location_longitude as lon,
      location_browser_lang as language,
      config_resolution,
      referer_type,
      referer_url as referrer
    FROM matomo_log_visit
    WHERE idsite = ?
  `;
    const queryParams: any[] = [matomoSiteId];

    if (config.startDate) {
        query += ' AND visit_first_action_time >= ?';
        queryParams.push(config.startDate);
    }
    if (config.endDate) {
        query += ' AND visit_first_action_time <= ?';
        queryParams.push(config.endDate);
    }

    const [visits] = await matomo.query(query, queryParams) as RowDataPacket[];

    for (const visit of visits as any[]) {
        const resolution = visit.config_resolution?.split('x') || ['0', '0'];
        metadataMap.set(visit.idvisit, {
            idvisit: visit.idvisit,
            browser: visit.browser || '',
            browser_version: visit.browser_version || '',
            os: visit.os || '',
            os_version: visit.os_version || '',
            device_type: visit.device_type || 1,
            country: visit.country || 'XX',
            region: visit.region || '',
            city: visit.city || '',
            lat: visit.lat || 0,
            lon: visit.lon || 0,
            language: visit.language || '',
            screen_width: parseInt(resolution[0], 10) || 0,
            screen_height: parseInt(resolution[1], 10) || 0,
            channel: mapReferrerType(visit.referer_type || 1),
            referrer: visit.referrer || '',
        });
    }

    return metadataMap;
}

/**
 * Map referrer type - copied from transformers to avoid circular dependency
 */
function mapReferrerType(matomoType: number): string {
    switch (matomoType) {
        case 1: return 'direct';
        case 2: return 'search';
        case 3: return 'referral';
        case 6: return 'campaign';
        case 7: return 'social';
        default: return 'direct';
    }
}

/**
 * Map device type
 */
function mapDeviceType(matomoDeviceType: number): string {
    switch (matomoDeviceType) {
        case 1: return 'desktop';
        case 2: return 'mobile';
        case 3: return 'tablet';
        default: return 'desktop';
    }
}

/**
 * Transform a Matomo action to a Rybbit event
 */
function transformActionToEvent(
    action: MatomoAction,
    rybbitSiteId: number,
    actionLookup: Map<number, MatomoActionLookup>,
    visitMetadata: Map<number, VisitMetadata>
): RybbitEvent | null {
    const sessionId = generateSessionId(action.idvisit, action.idsite);
    const visit = visitMetadata.get(action.idvisit);

    if (!visit) {
        // Skip if we don't have visit metadata
        return null;
    }

    // Determine event type and get URL
    let url = '';
    let pageTitle = '';
    let eventName = '';
    let eventType: 'pageview' | 'custom_event' | 'outbound_link' | 'error' = 'pageview';

    // Check if it's a custom event
    if (action.idaction_event_category) {
        eventType = 'custom_event';
        const category = action.idaction_event_category
            ? actionLookup.get(action.idaction_event_category)?.name || ''
            : '';
        const actionName = action.idaction_event_action
            ? actionLookup.get(action.idaction_event_action)?.name || ''
            : '';
        const name = action.idaction_event_name
            ? actionLookup.get(action.idaction_event_name)?.name || ''
            : '';
        eventName = buildEventName(category, actionName, name);
    } else if (action.idaction_url) {
        // Regular pageview
        eventType = 'pageview';
        const urlAction = actionLookup.get(action.idaction_url);
        url = urlAction?.name || '';

        // Check if it's an outlink or download based on action type
        if (urlAction?.type === 2) {
            eventType = 'outbound_link';
        }
    }

    // Get page title if available
    if (action.idaction_name) {
        const titleAction = actionLookup.get(action.idaction_name);
        pageTitle = titleAction?.name || '';
    }

    const urlParts = parseUrl(url);
    const props = buildProps(action);

    const event: RybbitEvent = {
        site_id: rybbitSiteId,
        timestamp: formatTimestampForClickHouse(action.server_time),
        session_id: sessionId,
        user_id: action.idvisitor.toString('hex'),
        hostname: urlParts.hostname,
        pathname: urlParts.pathname,
        querystring: urlParts.querystring,
        url_parameters: urlParts.url_parameters,
        page_title: pageTitle,
        referrer: visit.referrer,
        channel: visit.channel,
        browser: visit.browser,
        browser_version: visit.browser_version,
        operating_system: visit.os,
        operating_system_version: visit.os_version,
        language: visit.language,
        country: visit.country,
        region: visit.region,
        city: visit.city,
        lat: visit.lat,
        lon: visit.lon,
        screen_width: visit.screen_width,
        screen_height: visit.screen_height,
        device_type: mapDeviceType(visit.device_type),
        type: eventType,
        event_name: eventName,
        props: props,
        timezone: '',
    };

    return event;
}
