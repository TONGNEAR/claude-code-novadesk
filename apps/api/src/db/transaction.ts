import type { Db } from './client'

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const queues = new WeakMap<Db, Promise<unknown>>()

/**
 * รัน Transaction ทีละรายการต่อฐานข้อมูล
 * ฐานข้อมูลใช้ Connection เดียว ถ้าสองคำขอเปิด Transaction ซ้อนกัน SQLite จะโยน Error
 */
export const runInTransaction = <T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> => {
  const previous = queues.get(db) ?? Promise.resolve()
  const result = previous.then(() => db.transaction(work))
  // งานที่ล้มเหลวต้องไม่ทำให้คิวถัดไปค้าง ผู้เรียกยังได้รับ Error จาก result ตามปกติ
  queues.set(
    db,
    result.catch(() => undefined)
  )
  return result
}
