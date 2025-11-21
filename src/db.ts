import mysql from 'mysql2/promise';
import { createClient, ClickHouseClient } from '@clickhouse/client';
import dotenv from 'dotenv';

dotenv.config();

/**
 * MySQL connection for Matomo database
 */
let matomoConnection: mysql.Connection | null = null;

export async function getMatomoConnection(): Promise<mysql.Connection> {
    if (!matomoConnection) {
        matomoConnection = await mysql.createConnection({
            host: process.env.MATOMO_HOST || 'localhost',
            port: parseInt(process.env.MATOMO_PORT || '3307'),
            user: process.env.MATOMO_USER || 'matomo',
            password: process.env.MATOMO_PASSWORD || 'matomo',
            database: process.env.MATOMO_DATABASE || 'matomo',
            // Support large result sets
            supportBigNumbers: true,
            bigNumberStrings: false,
        });
        console.log('✓ Connected to Matomo database');
    }
    return matomoConnection;
}

/**
 * ClickHouse client for Rybbit analytics
 */
let clickhouseClient: ClickHouseClient | null = null;

export function getClickHouseClient(): ClickHouseClient {
    if (!clickhouseClient) {
        clickhouseClient = createClient({
            url: process.env.CLICKHOUSE_HOST || 'http://localhost:8123',
            database: process.env.CLICKHOUSE_DB || 'analytics',
            username: process.env.CLICKHOUSE_USER || 'default',
            password: process.env.CLICKHOUSE_PASSWORD || 'frog',
        });
        console.log('✓ Connected to ClickHouse');
    }
    return clickhouseClient;
}

/**
 * Close all database connections
 */
export async function closeConnections(): Promise<void> {
    if (matomoConnection) {
        await matomoConnection.end();
        matomoConnection = null;
        console.log('✓ Closed Matomo connection');
    }
    if (clickhouseClient) {
        await clickhouseClient.close();
        clickhouseClient = null;
        console.log('✓ Closed ClickHouse connection');
    }
}

/**
 * Test database connections
 */
export async function testConnections(): Promise<boolean> {
    try {
        // Test Matomo
        const matomo = await getMatomoConnection();
        const [rows] = await matomo.query('SELECT 1 as test');
        if (!rows || (rows as any[]).length === 0) {
            throw new Error('Matomo connection test failed');
        }

        // Test ClickHouse
        const clickhouse = getClickHouseClient();
        const result = await clickhouse.query({
            query: 'SELECT 1 as test',
            format: 'JSONEachRow',
        });
        const data = await result.json();
        if (!data || data.length === 0) {
            throw new Error('ClickHouse connection test failed');
        }

        console.log('✓ All database connections tested successfully');
        return true;
    } catch (error) {
        console.error('✗ Database connection test failed:', error);
        return false;
    }
}
