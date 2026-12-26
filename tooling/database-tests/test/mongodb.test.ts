import { mongodbAdapter } from '@authward/mongodb'
import { withoutDatabase } from '@authward/test-utils'
import { MongoClient } from 'mongodb'
import { pluginTableCases } from './cases'

const url = process.env.MONGODB_URL

if (!url) withoutDatabase('MongoDB needs MONGODB_URL')
else
  pluginTableCases('mongodb', async () => {
    const client = new MongoClient(url)
    const db = client.db(`authward_plugins_${Date.now()}`)
    return {
      adapter: mongodbAdapter(db, { client }),
      close: async () => {
        await db.dropDatabase()
        await client.close()
      },
    }
  })
