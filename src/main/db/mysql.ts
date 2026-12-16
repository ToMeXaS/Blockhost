import { createConnection } from 'mysql2/promise'
import type { AdminConnection } from './engine'

export async function connectAdmin(port: number, password: string): Promise<AdminConnection> {
  const conn = await createConnection({
    host: '127.0.0.1',
    port,
    user: 'root',
    password,
    multipleStatements: false,
    connectTimeout: 5000,
    supportBigNumbers: true,
    bigNumberStrings: true
  })
  return {
    async query(sql, params) {
      const [rows] = await conn.query(sql, params)
      return rows as unknown[]
    },
    async end() {
      await conn.end()
    }
  }
}
