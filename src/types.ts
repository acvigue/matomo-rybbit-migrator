/**
 * Type definitions for Matomo database tables and Rybbit target schema
 */

// Matomo log_visit table structure
export interface MatomoVisit {
    idvisit: number;
    idsite: number;
    idvisitor: Buffer;
    user_id?: string;
    visit_first_action_time: Date;
    visit_last_action_time: Date;
    visit_total_time: number; // in seconds
    visit_total_actions: number;
    visit_entry_idaction_name?: number;
    visit_entry_idaction_url?: number;
    visit_exit_idaction_name?: number;
    visit_exit_idaction_url?: number;
    referer_type?: number; // 1=direct, 2=search, 3=website, 6=campaign, 7=social
    referer_url?: string;
    referer_name?: string;
    referer_keyword?: string;
    location_country?: string; // ISO 3-char code (e.g., 'usa', 'gbr')
    location_region?: string; // char(3)
    location_city?: string;
    location_ip?: Buffer;
    location_latitude?: number; // decimal(9,6)
    location_longitude?: number; // decimal(9,6)
    location_browser_lang?: string;
    config_browser_name?: string;
    config_browser_version?: string;
    config_browser_engine?: string;
    config_os?: string; // char(3)
    config_os_version?: string;
    config_device_type?: number; // 1=desktop, 2=smartphone, 3=tablet
    config_device_brand?: string;
    config_device_model?: string;
    config_client_type?: number;
    config_resolution?: string;
    visit_goal_converted?: number;
    visit_goal_buyer?: number;
    visitor_returning?: number;
    visitor_seconds_since_first?: number;
    visitor_seconds_since_order?: number;
    visitor_seconds_since_last?: number;
    visitor_count_visits: number;
    visit_total_interactions?: number;
    visit_total_searches?: number;
    visit_total_events?: number;
    custom_dimension_1?: string;
    custom_dimension_2?: string;
    custom_dimension_3?: string;
    custom_dimension_4?: string;
    custom_dimension_5?: string;
}

// Matomo log_link_visit_action table structure
export interface MatomoAction {
    idlink_va: number;
    idsite: number;
    idvisit: number;
    idvisitor: Buffer;
    idaction_url?: number;
    idaction_url_ref?: number;
    idaction_name?: number;
    idaction_event_category?: number;
    idaction_event_action?: number;
    idaction_event_name?: number;
    server_time: Date;
    time_spent_ref_action?: number; // seconds spent on previous action
    custom_float?: number; // typically event value
    custom_var_k1?: string;
    custom_var_v1?: string;
    custom_var_k2?: string;
    custom_var_v2?: string;
    custom_var_k3?: string;
    custom_var_v3?: string;
    custom_var_k4?: string;
    custom_var_v4?: string;
    custom_var_k5?: string;
    custom_var_v5?: string;
    custom_dimension_1?: string;
    custom_dimension_2?: string;
    custom_dimension_3?: string;
    custom_dimension_4?: string;
    custom_dimension_5?: string;
}

// Matomo log_action table (lookup table for URLs, titles, etc.)
export interface MatomoActionLookup {
    idaction: number;
    name: string;
    type: number; // 1=URL, 2=outlink, 3=download, 4=page title, 5=site search, etc.
    hash: number;
    url_prefix?: number; // Used with type=1
}

// Matomo log_conversion table
export interface MatomoConversion {
    idvisit: number;
    idsite: number;
    idvisitor: Buffer;
    server_time: Date;
    idgoal: number;
    idorder?: string;
    items: number;
    revenue?: number;
    revenue_subtotal?: number;
    revenue_tax?: number;
    revenue_shipping?: number;
    revenue_discount?: number;
    idaction_url?: number;
    buster: number;
    idlink_va?: number;
}

// Rybbit Event structure (ClickHouse events table)
export interface RybbitEvent {
    site_id: number;
    timestamp: string; // Format: 'YYYY-MM-DD HH:MM:SS' for ClickHouse DateTime
    session_id: string;
    user_id: string;
    hostname: string;
    pathname: string;
    querystring: string;
    url_parameters: Record<string, string>;
    page_title: string;
    referrer: string;
    channel: string;
    browser: string;
    browser_version: string;
    operating_system: string;
    operating_system_version: string;
    language: string;
    country: string;
    region: string;
    city: string;
    lat: number;
    lon: number;
    screen_width: number;
    screen_height: number;
    device_type: string;
    type: 'pageview' | 'custom_event' | 'performance' | 'outbound_link' | 'error';
    event_name: string;
    props: Record<string, any>;
    // Web vitals
    lcp?: number;
    cls?: number;
    inp?: number;
    fcp?: number;
    ttfb?: number;
    // Optional
    ip?: string;
    timezone: string;
    // IP enrichment fields
    company?: string;
    company_domain?: string;
    company_type?: string;
    company_abuse_score?: number;
    asn?: number;
    asn_org?: string;
    asn_domain?: string;
    asn_type?: string;
    asn_abuse_score?: number;
    vpn?: string;
    crawler?: string;
    datacenter?: string;
    is_proxy?: boolean;
    is_tor?: boolean;
    is_satellite?: boolean;
}

// IP enrichment data from ipapi.is
export interface IPEnrichmentData {
    timezone?: string;
    company?: string;
    company_domain?: string;
    company_type?: string;
    company_abuse_score?: number;
    asn?: number;
    asn_org?: string;
    asn_domain?: string;
    asn_type?: string;
    asn_abuse_score?: number;
    vpn?: string;
    crawler?: string;
    datacenter?: string;
    is_proxy?: boolean;
    is_tor?: boolean;
    is_satellite?: boolean;
}

export interface IPAPIResponse {
    [ip: string]: {
        ip: string;
        is_vpn?: boolean;
        is_proxy?: boolean;
        is_tor?: boolean;
        is_satellite?: boolean;
        is_crawler?: boolean;
        is_datacenter?: boolean;
        datacenter?: {
            datacenter?: string;
        };
        company?: {
            name?: string;
            domain?: string;
            type?: string;
            abuser_score?: string;
        };
        asn?: {
            asn?: number;
            org?: string;
            domain?: string;
            type?: string;
            abuser_score?: string;
        };
        location?: {
            timezone?: string;
        };
    };
}

// Matomo to Rybbit site mapping
export interface SiteMapping {
    matomoSiteId: number;
    rybbitSiteId: number;
    siteName: string;
}

// Progress tracking
export interface ImportProgress {
    totalVisits: number;
    processedVisits: number;
    totalActions: number;
    processedActions: number;
    startTime: Date;
    currentBatch: number;
    errors: string[];
}

// Configuration
export interface ImportConfig {
    batchSize: number;
    matomoSiteIds?: number[];
    startDate?: Date;
    endDate?: Date;
}
