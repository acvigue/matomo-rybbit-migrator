import { IPEnrichmentData, IPAPIResponse } from './types.js';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

const IPAPI_URL = 'https://api.ipapi.is';
const IPAPI_KEY = process.env.IPAPI_KEY;
const BATCH_SIZE = 100;
const CACHE_FILE = join(process.cwd(), '.ip_cache.json');

// In-memory cache for IP enrichment data
const ipCache = new Map<string, IPEnrichmentData>();

/**
 * Load IP cache from file
 */
function loadCacheFromFile(): void {
    if (existsSync(CACHE_FILE)) {
        try {
            const data = readFileSync(CACHE_FILE, 'utf-8');
            const cacheData = JSON.parse(data) as Record<string, IPEnrichmentData>;

            for (const [ip, enrichment] of Object.entries(cacheData)) {
                ipCache.set(ip, enrichment);
            }

            console.log(`✓ Loaded ${ipCache.size} IPs from cache file`);
        } catch (error) {
            console.warn('Warning: Could not load IP cache file:', error);
        }
    }
}

/**
 * Save IP cache to file
 */
function saveCacheToFile(): void {
    try {
        const cacheData: Record<string, IPEnrichmentData> = {};

        for (const [ip, enrichment] of ipCache.entries()) {
            cacheData[ip] = enrichment;
        }

        writeFileSync(CACHE_FILE, JSON.stringify(cacheData, null, 2), 'utf-8');
        console.log(`✓ Saved ${ipCache.size} IPs to cache file`);
    } catch (error) {
        console.warn('Warning: Could not save IP cache file:', error);
    }
}

// Load cache on module initialization
loadCacheFromFile();

/**
 * Parse abuse score string to number
 * Format: "0.0352 (High)" -> 0.0352
 */
function parseAbuseScore(scoreString?: string): number | undefined {
    if (!scoreString) return undefined;
    const match = scoreString.match(/^([\d.]+)/);
    return match ? parseFloat(match[1]) : undefined;
}

/**
 * Enrich a batch of IP addresses with abuse scores and metadata
 */
async function enrichIPBatch(ips: string[]): Promise<Map<string, IPEnrichmentData>> {
    const enrichmentMap = new Map<string, IPEnrichmentData>();

    if (ips.length === 0) {
        return enrichmentMap;
    }

    try {
        const response = await fetch(IPAPI_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                ips: ips,
                key: IPAPI_KEY,
            }),
        });

        if (!response.ok) {
            console.error(`IP API request failed: ${response.status} ${response.statusText}`);
            return enrichmentMap;
        }

        const data = await response.json() as IPAPIResponse;

        // Parse response for each IP
        for (const [ip, ipData] of Object.entries(data)) {
            if (ip === 'total_elapsed_ms') continue; // Skip metadata field

            const enrichment: IPEnrichmentData = {
                timezone: ipData.location?.timezone,
                is_proxy: ipData.is_proxy,
                is_tor: ipData.is_tor,
                is_satellite: ipData.is_satellite,
                vpn: ipData.is_vpn ? 'yes' : '',
                crawler: ipData.is_crawler ? 'yes' : '',
                datacenter: ipData.is_datacenter ? (ipData.datacenter?.datacenter || 'yes') : '',
            };

            // Company data
            if (ipData.company) {
                enrichment.company = ipData.company.name;
                enrichment.company_domain = ipData.company.domain;
                enrichment.company_type = ipData.company.type;
                enrichment.company_abuse_score = parseAbuseScore(ipData.company.abuser_score);
            }

            // ASN data
            if (ipData.asn) {
                enrichment.asn = ipData.asn.asn;
                enrichment.asn_org = ipData.asn.org;
                enrichment.asn_domain = ipData.asn.domain;
                enrichment.asn_type = ipData.asn.type;
                enrichment.asn_abuse_score = parseAbuseScore(ipData.asn.abuser_score);
            }

            enrichmentMap.set(ip, enrichment);
            ipCache.set(ip, enrichment);
        }

        console.log(`  ✓ Enriched ${enrichmentMap.size} IPs`);
    } catch (error) {
        console.error('Error enriching IPs:', error);
    }

    return enrichmentMap;
}

/**
 * Enrich multiple IPs, batching requests
 */
export async function enrichIPs(ips: string[]): Promise<Map<string, IPEnrichmentData>> {
    const allEnrichments = new Map<string, IPEnrichmentData>();

    // Filter out cached IPs and empty strings
    const uncachedIPs = ips.filter(ip => ip && !ipCache.has(ip));

    // Add cached results
    for (const ip of ips) {
        if (ip && ipCache.has(ip)) {
            allEnrichments.set(ip, ipCache.get(ip)!);
        }
    }

    if (uncachedIPs.length === 0) {
        return allEnrichments;
    }

    console.log(`  Enriching ${uncachedIPs.length} unique IPs (${ips.length - uncachedIPs.length} cached)...`);

    // Process in batches
    for (let i = 0; i < uncachedIPs.length; i += BATCH_SIZE) {
        const batch = uncachedIPs.slice(i, i + BATCH_SIZE);
        const batchEnrichments = await enrichIPBatch(batch);

        for (const [ip, enrichment] of batchEnrichments) {
            allEnrichments.set(ip, enrichment);
        }

        // Rate limiting: wait a bit between batches
        if (i + BATCH_SIZE < uncachedIPs.length) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }

    // Save updated cache to file
    saveCacheToFile();

    return allEnrichments;
}

/**
 * Get enrichment data for a single IP (from cache or return empty)
 */
export function getIPEnrichment(ip: string): IPEnrichmentData | undefined {
    return ipCache.get(ip);
}

/**
 * Clear the IP enrichment cache (memory and file)
 */
export function clearIPCache(): void {
    ipCache.clear();
    saveCacheToFile();
}
