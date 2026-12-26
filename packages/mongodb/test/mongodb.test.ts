import { runAdapterSuite, withoutDatabase } from '@authward/test-utils'
import { MongoClient } from 'mongodb'
import { mongodbAdapter } from '../src/mongodb-adapter'

// CI runs a one-node replica set, so transactions work. Set MONGODB_URL to run locally.
const url = process.env.MONGODB_URL

if (!url) withoutDatabase('mongodb needs MONGODB_URL')
else {
  const client = new MongoClient(url)
  runAdapterSuite({
    name: 'mongodb',
    make: async () => {
      const db = client.db(`authward_${Date.now()}`)
      await db.dropDatabase()
      return mongodbAdapter(db, { client })
    },
    close: () => client.close(),
  })
}
