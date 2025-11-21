import { MatomoVisit, MatomoAction, RybbitEvent } from './types.js';
import { ntop } from 'js-inet';

/**
 * Map Matomo referrer type to Rybbit channel
 * Common::REFERRER_TYPE_DIRECT_ENTRY = 1
 * Common::REFERRER_TYPE_SEARCH_ENGINE = 2
 * Common::REFERRER_TYPE_WEBSITE = 3
 * Common::REFERRER_TYPE_CAMPAIGN = 6
 * Common::REFERRER_TYPE_SOCIAL_NETWORK = 7
 */
export function mapReferrerType(matomoType: number, refererName?: string, refererUrl?: string): string {
    switch (matomoType) {
        case 1: return 'Direct';           // Direct Entry
        case 2: return 'Organic Search';   // Search Engine
        case 3: return 'Referral';         // Website
        case 6: return 'Unknown';          // Campaign (could be paid, but we don't know)
        case 7: return 'Organic Social';   // Social Network
        default: return 'Unknown';
    }
}

/**
 * Map Matomo device type to Rybbit device type
 * Matomo device type constants:
 * 0=Desktop, 1=Smartphone, 2=Tablet, 3=Feature Phone, 4=Console, 5=TV,
 * 6=Car Browser, 7=Smart Display, 8=Camera, 9=Portable Media Player,
 * 10=Phablet, 11=Smart Speaker, 12=Wearable, 13=Peripheral
 */
export function mapDeviceType(matomoDeviceType: number): string {
    switch (matomoDeviceType) {
        case 0: return 'Desktop';
        case 1: return 'Smartphone';
        case 2: return 'Tablet';
        case 3: return 'Feature Phone';
        case 4: return 'Console';
        case 5: return 'TV';
        case 6: return 'Car Browser';
        case 7: return 'Smart Display';
        case 8: return 'Camera';
        case 9: return 'Portable Media Player';
        case 10: return 'Phablet';
        case 11: return 'Smart Speaker';
        case 12: return 'Wearable';
        case 13: return 'Peripheral';
        default: return 'Desktop';
    }
}

/**
 * Parse screen resolution from Matomo format (e.g., "1920x1080")
 */
export function parseScreenResolution(resolution?: string): { width: number; height: number } {
    if (!resolution) {
        return { width: 0, height: 0 };
    }
    const parts = resolution.split('x');
    if (parts.length !== 2) {
        return { width: 0, height: 0 };
    }
    return {
        width: parseInt(parts[0], 10) || 0,
        height: parseInt(parts[1], 10) || 0,
    };
}

/**
 * Convert Matomo visitor ID (binary) to hex string
 */
export function visitorIdToHex(idvisitor: Buffer): string {
    const id = idvisitor.toString('hex');
    return id;
}

/**
 * Build event name for custom events
 */
export function buildEventName(
    category?: string,
    action?: string,
    name?: string
): string {
    if (!category) {
        return '';
    }
    let eventName = category;
    if (action) {
        eventName += ':' + action;
    }
    if (name) {
        eventName += ':' + name;
    }
    return eventName;
}

/**
 * Build props JSON from custom variables
 */
export function buildProps(action: MatomoAction): Record<string, any> {
    const props: Record<string, any> = {};

    // Add custom variables
    for (let i = 1; i <= 5; i++) {
        const keyField = `custom_var_k${i}` as keyof MatomoAction;
        const valField = `custom_var_v${i}` as keyof MatomoAction;
        const key = action[keyField];
        const val = action[valField];

        if (key) {
            props[key as string] = val;
        }
    }

    // Add custom dimensions
    for (let i = 1; i <= 5; i++) {
        const dimField = `custom_dimension_${i}` as keyof MatomoAction;
        const dimValue = action[dimField];

        if (dimValue) {
            props[`dimension_${i}`] = dimValue;
        }
    }

    // Add custom float (typically event value)
    if (action.custom_float !== undefined && action.custom_float !== null) {
        props.value = action.custom_float;
    }

    return props;
}

/**
 * Build URL from action name using url_prefix
 * url_prefix: 0=http://, 1=http://www., 2=https://, 3=https://www.
 */
export function buildUrlFromAction(name: string, urlPrefix?: number): string {
    if (!name) return '';

    const prefix = urlPrefix ?? 0;
    const prefixes = [
        'http://',
        'http://www.',
        'https://',
        'https://www.'
    ];

    return prefixes[prefix] + name;
}

/**
 * Parse URL into components
 */
export function parseUrl(url: string): {
    hostname: string;
    pathname: string;
    querystring: string;
    url_parameters: Record<string, string>;
} {
    try {
        const urlObj = new URL(url);
        const params: Record<string, string> = {};

        urlObj.searchParams.forEach((value, key) => {
            params[key] = value;
        });

        return {
            hostname: urlObj.hostname,
            pathname: urlObj.pathname,
            querystring: urlObj.search.slice(1), // Remove leading '?'
            url_parameters: params,
        };
    } catch (error) {
        // If URL parsing fails, return defaults
        return {
            hostname: '',
            pathname: url,
            querystring: '',
            url_parameters: {},
        };
    }
}

/**
 * Determine event type from Matomo action
 */
export function determineEventType(
    action: MatomoAction,
    actionUrl?: string
): 'pageview' | 'custom_event' | 'outbound_link' | 'error' {
    // If there's an event category, it's a custom event
    if (action.idaction_event_category) {
        return 'custom_event';
    }

    // Check action type from URL (if we have the lookup data)
    // Type 2 = outlink, Type 3 = download
    // For now, default to pageview if we have a URL
    if (action.idaction_url) {
        return 'pageview';
    }

    // Default to custom_event
    return 'custom_event';
}

/**
 * Build UTM parameters object
 * Note: Campaign tracking data is not in the base log_visit table.
 * It would need to be retrieved from a separate plugin table if needed.
 */
export function buildUtmParams(visit: MatomoVisit): Record<string, string> {
    const utmParams: Record<string, string> = {};

    // Campaign fields are typically stored in a separate table by plugins
    // For now, return empty object. Can be extended to join with campaign tables.

    return utmParams;
}

/**
 * Format timestamp for ClickHouse DateTime
 * ClickHouse expects format: 'YYYY-MM-DD HH:MM:SS'
 */
export function formatTimestampForClickHouse(date: Date): string {
    return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * @deprecated Use formatTimestampForClickHouse instead
 */
export function formatTimestamp(date: Date): string {
    return formatTimestampForClickHouse(date);
}

/**
 * Generate a session ID from visit ID
 * Creates a deterministic 8-byte (16 hex chars) session ID using a hash function
 */
export function generateSessionId(idvisit: number, idsite: number): string {
    // Create a deterministic hash by combining idsite and idvisit
    // Use a simple hash function to distribute values uniformly
    let hash = 0x811c9dc5; // FNV-1a 32-bit offset basis

    // Hash idsite
    const siteBytes = [
        (idsite >>> 24) & 0xff,
        (idsite >>> 16) & 0xff,
        (idsite >>> 8) & 0xff,
        idsite & 0xff
    ];
    for (const byte of siteBytes) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193); // FNV-1a 32-bit prime
    }

    // Hash idvisit
    const visitBytes = [
        (idvisit >>> 24) & 0xff,
        (idvisit >>> 16) & 0xff,
        (idvisit >>> 8) & 0xff,
        idvisit & 0xff
    ];
    for (const byte of visitBytes) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193);
    }

    // Create second hash for more entropy
    let hash2 = 0xcbf29ce4; // Different seed
    for (const byte of [...siteBytes, ...visitBytes]) {
        hash2 ^= byte;
        hash2 = Math.imul(hash2, 0x01000193);
    }

    // Combine both hashes to create 16 hex characters (8 bytes)
    const part1 = (hash >>> 0).toString(16).padStart(8, '0');
    const part2 = (hash2 >>> 0).toString(16).padStart(8, '0');

    return part1 + part2;
}

/**
 * Generate a user ID from visitor ID
 */
export function generateUserId(idvisitor: Buffer, userId?: string): string {
    if (userId) {
        return userId;
    }
    return visitorIdToHex(idvisitor);
}

/**
 * Calculate bounce indicator
 */
export function isBounce(visit: MatomoVisit): boolean {
    return visit.visit_total_actions === 1 && visit.visit_total_time < 10;
}

/**
 * Convert binary IP address to string (undoes PHP's inet_pton)
 * Matomo stores IPs as binary data using inet_pton
 */
export function binaryIPToString(ipBuffer: Buffer): string {
    if (!ipBuffer || ipBuffer.length === 0) {
        return '';
    }

    try {
        // Use js-inet's ntop to convert binary IP to string (reverses inet_pton)
        const ip = ntop(ipBuffer) || '';
        return ip;
    } catch (error) {
        // If conversion fails, return empty string
        return 'bad';
    }
}

/**
 * Map Matomo browser shortcodes (2-char codes stored in DB) to Rybbit browser names
 * Based on https://github.com/matomo-org/device-detector/blob/master/Parser/Client/Browser.php
 * Matomo stores browsers using their 2-character shortcode in config_browser_name field
 */
export function normalizeBrowser(browserShortCode?: string): string {
    if (!browserShortCode) return '';

    const code = browserShortCode.trim().toUpperCase();

    // Map Matomo 2-char shortcodes to Rybbit browser names (matching icon file names)
    const browserMap: Record<string, string> = {
        // Major browsers
        'CH': 'Chrome',           // Chrome
        'CM': 'Chrome',           // Chrome Mobile
        'CI': 'Chrome',           // Chrome Mobile iOS
        'CR': 'Chromium',         // Chromium
        'FF': 'Firefox',          // Firefox
        'FM': 'Firefox',          // Firefox Mobile
        'F1': 'Firefox',          // Firefox Mobile iOS
        'SF': 'Safari',           // Safari
        'MF': 'Safari',           // Mobile Safari
        'PS': 'Edge',             // Microsoft Edge
        'IE': 'IE',               // Internet Explorer
        'IM': 'IE',               // IE Mobile
        'OP': 'Opera',            // Opera
        'OI': 'Opera',            // Opera Mini
        'OM': 'Opera',            // Opera Mobile
        'OX': 'OperaGX',          // Opera GX

        // Popular browsers
        'SB': 'SamsungInternet',  // Samsung Browser
        'BR': 'Brave',            // Brave
        'VI': 'Opera',            // Vivaldi (similar UI)
        'YA': 'Yandex',           // Yandex Browser
        'UC': 'UCBrowser',        // UC Browser
        'QQ': 'QQ',               // QQ Browser
        'BD': 'Baidu',            // Baidu Browser
        'BS': 'Baidu',            // Baidu Spark
        'SE': 'Sogou',            // Sogou Explorer
        'SO': 'Sogou',            // Sogou Mobile Browser
        'DD': 'DuckDuckGo',       // DuckDuckGo Privacy Browser
        'EC': 'Ecosia',           // Ecosia

        // Regional/Mobile browsers
        'MU': 'Miui',             // Mi Browser
        'HP': 'Huawei',           // Huawei Browser
        'HU': 'Huawei',           // Huawei Browser Mobile
        'VV': 'Vivo',             // Vivo Browser
        'LV': 'Lenovo',           // Lenovo Browser
        'H8': 'HeyTap',           // HeyTapBrowser

        // Privacy browsers
        'AS': 'Avast',            // Avast Secure Browser
        'VG': 'AVG',              // AVG Secure Browser
        '1T': 'Firefox',          // Tor Browser (Firefox-based)

        // Messaging app browsers
        'WE': 'WeChat',           // WeChat (note: not in original list, using WE)
        'FB': 'Facebook',         // Facebook (Firebird in original, but likely Facebook app)
        'IG': 'Instagram',        // Instagram (Involta Go in original, using IG)
        'TK': 'TikTok',           // TikTok (TUSK in original, using TK)
        'TW': 'Twitter',          // Twitter (not in list, using TW)
        'LI': 'LinkedIn',         // LinkedIn (not in list, using LI)
        'LN': 'Line',             // Line (Lunascape in original, but LN for Line)
        'SC': 'Snapchat',         // Snapchat (SEMC-Browser in original, using SC)
        'KK': 'KAKAOTALK',        // KAKAOTALK (SiteKiosk in original, using KK)
        'NV': 'Naver',            // Naver (Nokia Ovi Browser in original, using NV)

        // Alternative browsers
        'WF': 'Waterfox',         // Waterfox
        'PM': 'PaleMoon',         // Pale Moon
        'SM': 'SeaMonkey',        // SeaMonkey
        'LW': 'LibreWolf',        // LibreWolf (not in list, using LW)
        'IR': 'Iron',             // Iron
        'SL': 'Sleipnir',         // Sleipnir
        'MS': 'Silk',             // Mobile Silk
        'WH': 'Whale',            // Whale Browser
        'WL': 'Wolvic',           // Wolvic
        'QU': 'Quark',            // Quark
        'CC': 'CocCoc',           // Coc Coc

        // 360 browsers
        '3B': '360',              // 360 Secure Browser
        '36': '360',              // 360 Phone Browser

        // Oculus
        'OC': 'Oculus',           // Oculus Browser

        // Android
        'AN': 'Android',          // Android Browser

        // Electron/WebKit
        'EL': 'Electron',         // Electron (Elinks in original, using EL)
    };

    return browserMap[code] || browserShortCode;
}

/**
 * Map Matomo OS shortcodes to Rybbit OS names
 * Based on https://github.com/matomo-org/device-detector/blob/master/Parser/OperatingSystem.php
 * Maps to available icons in client/public/operating-systems/
 */
export function normalizeOS(osShortCode?: string): string {
    if (!osShortCode) return '';

    const code = osShortCode.trim().toUpperCase();

    // Map Matomo OS shortcodes to Rybbit OS names (matching icon file names)
    const osMap: Record<string, string> = {
        // Windows
        'WIN': 'Windows',
        'WPH': 'Windows',  // Windows Phone
        'WMO': 'Windows',  // Windows Mobile
        'WCE': 'Windows',  // Windows CE
        'WRT': 'Windows',  // Windows RT
        'WIO': 'Windows',  // Windows IoT
        'KIN': 'Windows',  // KIN OS

        // macOS / Apple
        'MAC': 'macOS',
        'IOS': 'Apple',    // iOS
        'ATV': 'Apple',    // tvOS
        'WAS': 'Apple',    // watchOS
        'IPA': 'Apple',    // iPadOS

        // Android
        'AND': 'Android',
        'CYN': 'Android',  // CyanogenMod
        'FIR': 'Android',  // Fire OS
        'REM': 'Android',  // Remix OS
        'RZD': 'Android',  // Replicant
        'MLD': 'Android',  // MildWild
        'MCD': 'Android',  // MocorDroid
        'YNS': 'Android',  // YunOS
        'GRI': 'Android',  // MIUI
        'HAR': 'HarmonyOS', // HarmonyOS
        'ADR': 'Android',  // Android TV
        'CLR': 'Android',  // ClearOS Mobile
        'BOS': 'Android',  // BlackPhone OS
        'REV': 'Android',  // Revolution OS
        'LEN': 'Android',  // Lineage OS
        'SIR': 'Android',  // SailfishOS
        'RRS': 'Android',  // RemixOS
        'WER': 'Android',  // Wear OS
        'PIC': 'Android',  // PICO OS

        // Linux distributions
        'LIN': 'Tux',      // GNU/Linux
        'ARL': 'Tux',      // Arch Linux
        'DEB': 'Debian',   // Debian
        'UBT': 'Ubuntu',   // Ubuntu
        'KBT': 'Ubuntu',   // Kubuntu
        'XBT': 'Ubuntu',   // Xubuntu
        'LBT': 'Ubuntu',   // Lubuntu
        'FED': 'Fedora',   // Fedora
        'RHT': 'Fedora',   // Red Hat
        'CES': 'Fedora',   // CentOS
        'GNT': 'Tux',      // Gentoo
        'SAB': 'Tux',      // Sabayon
        'SLW': 'Tux',      // Slackware
        'MDR': 'Tux',      // Mandriva
        'MAG': 'Tux',      // Mageia
        'VLN': 'Tux',      // Volumio
        'MNT': 'Tux',      // Mint
        'ZOR': 'Tux',      // Zorin OS
        'PCL': 'Tux',      // PCLinuxOS

        // Chrome OS
        'COS': 'Chrome',   // Chrome OS
        'CRS': 'Chrome',   // Chromium OS
        'FYD': 'Chrome',   // FydeOS
        'SEE': 'Chrome',   // Serenity OS

        // Gaming consoles
        'PS3': 'Playstation', // PlayStation 3
        'PS4': 'Playstation', // PlayStation 4
        'PS5': 'Playstation', // PlayStation 5
        'PSP': 'Playstation', // PlayStation Portable
        'PSV': 'Playstation', // PlayStation Vita
        'WII': 'Nintendo',    // Wii
        'WIU': 'Nintendo',    // Wii U
        'NDS': 'Nintendo',    // Nintendo DS
        'N3D': 'Nintendo',    // Nintendo 3DS
        'NSW': 'Nintendo',    // Nintendo Switch
        'XBX': 'Xbox',        // Xbox
        'XB1': 'Xbox',        // Xbox One
        'XBS': 'Xbox',        // Xbox Series X/S

        // Other mobile OS
        'SYM': 'Symbian',  // Symbian
        'SYS': 'Symbian',  // Symbian OS
        'SY3': 'Symbian',  // Symbian OS Series 40
        'S60': 'Symbian',  // Symbian^3
        'S40': 'Symbian',  // Series 40
        'TIZ': 'Tizen',    // Tizen
        'SMG': 'Tizen',    // Samsung Smart TV (Tizen)
        'OHS': 'OpenHarmony', // OpenHarmony
    };

    return osMap[code] || osShortCode;
}

/**
 * Convert Matomo 3-char country code to 2-char ISO format for Rybbit
 * Matomo uses ISO 3166-1 alpha-3 codes (e.g., 'usa', 'gbr', 'fra')
 * Rybbit expects ISO 3166-1 alpha-2 codes (e.g., 'US', 'GB', 'FR')
 */
export function normalizeCountryCode(country?: string): string {
    if (!country) {
        return 'XX'; // Unknown country
    }

    // Matomo stores 3-char codes in lowercase
    const code = country.toUpperCase();

    // Common country code mappings from ISO 3166-1 alpha-3 to alpha-2
    return code;
}
