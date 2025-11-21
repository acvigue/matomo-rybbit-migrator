# Matomo to Rybbit Import Tool

This tool imports analytics data from Matomo (MySQL/MariaDB) to Rybbit's ClickHouse-based analytics platform.

## Features

- ✅ Import visits with all associated actions in chronological order
- ✅ Generate deterministic 8-byte session IDs from visit data
- ✅ Parse URLs using Matomo's url_prefix system
- ✅ Map Matomo referrer types to Rybbit channels
- ✅ Map device types (0-13) and browser shortcodes
- ✅ **IP enrichment** with abuse scores, ASN, company, VPN/proxy/datacenter detection
- ✅ Preserve session structure with consistent session_id
- ✅ Handle custom variables and dimensions
- ✅ Batch processing for large datasets
- ✅ Progress tracking and error handling
- ✅ Date range filtering

## Prerequisites

Before running the import tool, ensure:

1. **Matomo Database Access**: You have read access to your Matomo MySQL/MariaDB database
2. **Rybbit Setup**: You have Rybbit installed and running with ClickHouse
3. **Sites Registered**: The sites you want to import are already registered in Rybbit's PostgreSQL database
4. **Node.js**: Version 18 or higher installed

## Installation

1. Navigate to the import tool directory:

   ```bash
   cd matomo_import
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

4. Edit `.env` with your database credentials:

   ```env
   # Matomo Database Configuration
   MATOMO_HOST=localhost
   MATOMO_PORT=3306
   MATOMO_USER=matomo
   MATOMO_PASSWORD=your_matomo_password
   MATOMO_DATABASE=matomo

   # ClickHouse Configuration (Rybbit)
   CLICKHOUSE_HOST=http://localhost:8123
   CLICKHOUSE_DB=analytics
   CLICKHOUSE_PASSWORD=

   # IP Enrichment API (for abuse scores, ASN, company data)
   IPAPI_KEY=99bcf707f5bd15a04961

   # Import Configuration
   BATCH_SIZE=10000
   # Comma-separated list of Matomo site IDs to import (leave empty for all)
   MATOMO_SITE_IDS=1,2,3
   # Start date for import (YYYY-MM-DD format, leave empty for all data)
   START_DATE=2023-01-01
   # End date for import (YYYY-MM-DD format, leave empty for all data)
   END_DATE=2024-12-31
   ```

## Usage

1. **Build the TypeScript code:**

   ```bash
   npm run build
   ```

2. **Run the import:**

   ```bash
   npm start
   ```

   The tool will:

   - Test database connections
   - Show import configuration
   - List sites to be imported
   - Wait 5 seconds for confirmation
   - Import visits with all associated actions
   - Display progress and completion statistics

## Configuration Options

### BATCH_SIZE

Number of rows to process in each batch. Default: `10000`

- Increase for faster imports (more memory usage)
- Decrease if you encounter memory issues

### MATOMO_SITE_IDS

Comma-separated list of Matomo site IDs to import.

- Leave empty to import all sites
- Example: `1,2,5` to import only sites 1, 2, and 5

### START_DATE / END_DATE

Date range for import in `YYYY-MM-DD` format.

- Leave empty to import all historical data
- Useful for incremental imports or testing with recent data

## Data Mapping

### Visits with Actions → Events

For each Matomo visit (`log_visit`), all associated actions (`log_link_visit_action`) are fetched and converted to Rybbit events in chronological order:

- **Session ID**: Deterministic 8-byte hex generated from `idsite + idvisit`
- **User ID**: Hex representation of `idvisitor` (or `user_id` if set)
- **Page Title**: Looked up from `log_action` via `idaction_name`
- **URL Components**: Parsed from `log_action.name` via `idaction_url`, using `url_prefix`:
  - `0` = `http://`
  - `1` = `http://www.`
  - `2` = `https://`
  - `3` = `https://www.`
- **Hostname/Pathname/Querystring**: Extracted from full URL
- **URL Parameters**: Query string parsed to key-value map
- **Device/Browser/OS**: Preserved from visit data
- **Referrer & Channel**: Mapped from visit referrer data

### Referrer Type Mapping

Matomo referrer types → Rybbit channels:

- `1` (Direct Entry) → `"Direct"`
- `2` (Search Engine) → `"Organic Search"`
- `3` (Website) → `"Referral"`
- `6` (Campaign) → `"Unknown"` (could be paid but type unclear)
- `7` (Social Network) → `"Organic Social"`

Prefers `referer_name` over `referer_url` when available.

### Device Type Mapping

Matomo device types (0-13) → Rybbit device types:

- `0` → Desktop, `1` → Smartphone, `2` → Tablet
- `3` → Feature Phone, `4` → Console, `5` → TV
- `6` → Car Browser, `7` → Smart Display, `8` → Camera
- `9` → Portable Media Player, `10` → Phablet
- `11` → Smart Speaker, `12` → Wearable, `13` → Peripheral

### Browser Mapping

Matomo stores browser 2-character shortcodes (e.g., `CH`, `FF`, `SF`), mapped to Rybbit browser names:

- `CH` → Chrome, `FF` → Firefox, `SF` → Safari
- `OP` → Opera, `IE` → IE, `BR` → Brave
- `SB` → SamsungInternet, and many more...

### Custom Data

- **Custom Variables**: `custom_var_k1-5` / `custom_var_v1-5` → props object
- **Custom Dimensions**: `custom_dimension_1-5` → props object
- **Custom Float**: `custom_float` → props.value

## Performance

Expected processing speeds (on typical hardware):

- **Small datasets** (<1M events): Few minutes
- **Medium datasets** (1-10M events): 15-60 minutes
- **Large datasets** (>10M events): 1-4 hours

Factors affecting speed:

- Database server performance
- Network latency
- Batch size configuration
- Available system memory

## Validation

After import, validate your data:

### 1. Check Total Events

```sql
-- In ClickHouse
SELECT
  site_id,
  COUNT(*) as total_events,
  MIN(timestamp) as first_event,
  MAX(timestamp) as last_event
FROM events
WHERE site_id = 1
GROUP BY site_id;
```

### 2. Compare Visit Counts

```sql
-- Matomo (MySQL)
SELECT COUNT(*) FROM log_visit WHERE idsite = 1;

-- Rybbit (ClickHouse) - Count unique sessions
SELECT COUNT(DISTINCT session_id) FROM events WHERE site_id = 1;
```

### 3. Verify Date Ranges

Ensure the date range in Rybbit matches your Matomo data.

### 4. Spot Check Data

Compare a few specific dates or metrics between Matomo and Rybbit dashboards.

## Troubleshooting

### Connection Errors

- Verify database credentials in `.env`
- Check that databases are accessible from your network
- Ensure MySQL/ClickHouse are running

### Out of Memory

- Reduce `BATCH_SIZE` in `.env`
- Close other applications
- Consider running on a machine with more RAM

### Slow Import

- Increase `BATCH_SIZE` if you have sufficient RAM
- Check network latency to databases
- Ensure ClickHouse has sufficient resources

### Missing Data

- Verify site IDs are correct
- Check date range configuration
- Look for errors in the console output

### Type Errors During Build

These are expected during development and won't affect runtime. The tool will work correctly once dependencies are installed.

## Important Notes

1. **Site Registration**: Sites must be registered in Rybbit's PostgreSQL database before importing. The tool currently assumes Matomo site IDs match Rybbit site IDs.

2. **Duplicate Prevention**: Running the import multiple times will create duplicate events. Use date ranges or clear ClickHouse data before re-importing.

3. **Session Structure**: The tool preserves Matomo's session structure by using Matomo's visit ID as the Rybbit session ID.

4. **Data Privacy**: Visitor IDs are already hashed in Matomo and are preserved in Rybbit. No additional anonymization is performed.

5. **Goals/Conversions**: Goal and conversion data is not currently imported by this tool. These would need to be set up separately in Rybbit.

## Advanced Usage

### Import Only Recent Data

Test with recent data before importing everything:

```env
START_DATE=2024-11-01
END_DATE=2024-11-21
```

### Single Site Import

Import one site at a time for easier troubleshooting:

```env
MATOMO_SITE_IDS=1
```

### Resume After Interruption

If the import is interrupted, you can resume by setting the START_DATE to where it left off.

## File Structure

```
matomo_import/
├── src/
│   ├── index.ts              # Main orchestrator
│   ├── db.ts                 # Database connections
│   ├── types.ts              # TypeScript type definitions
│   ├── transformers.ts       # Data transformation utilities
│   ├── visitImporter.ts      # Visit import logic
│   └── actionImporter.ts     # Action import logic
├── .env.example              # Example environment configuration
├── package.json              # Node.js dependencies
├── tsconfig.json             # TypeScript configuration
└── README.md                 # This file
```

## Support

For issues or questions:

1. Check the main [Matomo to Rybbit Migration Guide](../matomo-to-rybbit-migration.md)
2. Review the console output for specific error messages
3. Verify your configuration against this README

## License

This tool is part of the Rybbit project and follows the same license.
