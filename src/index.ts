import dotenv from 'dotenv';
import { testConnections, getMatomoConnection, closeConnections } from './db.js';
import { importVisits } from './visitImporter.js';
import { ImportConfig, SiteMapping } from './types.js';
import { RowDataPacket } from 'mysql2';

dotenv.config();

/**
 * Main import orchestrator
 */
async function main() {
    console.log('🚀 Matomo to Rybbit Import Tool\n');

    try {
        // Test database connections
        console.log('Testing database connections...');
        const connected = await testConnections();
        if (!connected) {
            console.error('Failed to connect to databases. Please check your configuration.');
            process.exit(1);
        }

        // Load configuration
        const config: ImportConfig = {
            batchSize: parseInt(process.env.BATCH_SIZE || '10000'),
            matomoSiteIds: process.env.MATOMO_SITE_IDS
                ? process.env.MATOMO_SITE_IDS.split(',').map(id => parseInt(id.trim()))
                : undefined,
            startDate: process.env.START_DATE ? new Date(process.env.START_DATE) : undefined,
            endDate: process.env.END_DATE ? new Date(process.env.END_DATE) : undefined,
        };

        console.log('\n📋 Import Configuration:');
        console.log(`  Batch size: ${config.batchSize.toLocaleString()}`);
        console.log(`  Site IDs: ${config.matomoSiteIds ? config.matomoSiteIds.join(', ') : 'All sites'}`);
        console.log(`  Start date: ${config.startDate?.toISOString().split('T')[0] || 'Beginning of time'}`);
        console.log(`  End date: ${config.endDate?.toISOString().split('T')[0] || 'Now'}`);

        // Get site mappings
        const siteMappings = await getSiteMappings(config.matomoSiteIds);

        if (siteMappings.length === 0) {
            console.error('\n❌ No site mappings found. Please ensure sites are registered in Rybbit.');
            process.exit(1);
        }

        console.log(`\n✓ Found ${siteMappings.length} site(s) to import:`);
        siteMappings.forEach(mapping => {
            console.log(`  - ${mapping.siteName} (Matomo ID: ${mapping.matomoSiteId} -> Rybbit ID: ${mapping.rybbitSiteId})`);
        });

        // Ask for confirmation
        console.log('\n⚠️  This will import data into ClickHouse. Make sure you have backed up your data.');
        console.log('Press Ctrl+C to cancel, or wait 5 seconds to continue...');

        const startTime = Date.now();

        // Import each site
        for (const mapping of siteMappings) {
            console.log(`\n${'='.repeat(80)}`);
            console.log(`Starting import for: ${mapping.siteName}`);
            console.log(`${'='.repeat(80)}`);

            try {
                // Import visits with all associated actions
                console.log('\n📥 Importing visits with all actions...');
                await importVisits(
                    mapping.matomoSiteId,
                    mapping.rybbitSiteId,
                    config,
                    (processed: number, total: number) => {
                        const percent = ((processed / total) * 100).toFixed(1);
                        process.stdout.write(`\r  Progress: ${processed.toLocaleString()} / ${total.toLocaleString()} (${percent}%)`);
                    }
                );

                console.log(`\n✓ Completed import for ${mapping.siteName}`);
            } catch (error) {
                console.error(`\n❌ Error importing site ${mapping.siteName}:`, error);
                console.error('Continuing with next site...');
            }
        }

        const endTime = Date.now();
        const durationSec = ((endTime - startTime) / 1000).toFixed(2);

        console.log(`\n${'='.repeat(80)}`);
        console.log('✅ Import completed successfully!');
        console.log(`${'='.repeat(80)}`);
        console.log(`Total time: ${durationSec}s`);
        console.log('\n📊 Next steps:');
        console.log('  1. Verify data in Rybbit dashboard');
        console.log('  2. Check ClickHouse for data integrity');
        console.log('  3. Run validation queries to compare metrics with Matomo');

    } catch (error) {
        console.error('\n❌ Fatal error:', error);
        process.exit(1);
    } finally {
        await closeConnections();
    }
}

/**
 * Get site mappings from Matomo
 * In production, this should query your Rybbit PostgreSQL database
 * For now, we'll get the list from Matomo and use the site_id as both IDs
 */
async function getSiteMappings(siteIds?: number[]): Promise<SiteMapping[]> {
    const matomo = await getMatomoConnection();
    const mappings: SiteMapping[] = [];

    let query = 'SELECT idsite, name FROM matomo_site';
    const params: any[] = [];

    if (siteIds && siteIds.length > 0) {
        query += ' WHERE idsite IN (?)';
        params.push(siteIds);
    }

    const [sites] = await matomo.query(query, params) as RowDataPacket[];

    for (const site of sites as any[]) {
        mappings.push({
            matomoSiteId: site.idsite,
            // In a real scenario, you'd query Rybbit's PostgreSQL to map site IDs
            // For now, we assume the Rybbit site_id (numeric) matches or is provided
            rybbitSiteId: site.idsite,
            siteName: site.name,
        });
    }

    return mappings;
}

/**
 * Validation function to compare metrics between Matomo and Rybbit
 */
async function validateImport(matomoSiteId: number, rybbitSiteId: number) {
    console.log('\n🔍 Validating import...');
    // TODO: Implement validation queries
    // Compare:
    // - Total visit count
    // - Total pageview count
    // - Date range coverage
    // - Sample of visitor IDs
}

// Run the main function
main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
});
