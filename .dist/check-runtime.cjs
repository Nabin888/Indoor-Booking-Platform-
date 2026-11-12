const { PrismaClient } = require('@prisma/client');
const Redis = require('ioredis');
(async () => {
  const db = new PrismaClient();
  const redis = new Redis(process.env.REDIS_URL, {lazyConnect:true,maxRetriesPerRequest:1});
  try {
    await db.$connect();
    await redis.connect();
    console.log(JSON.stringify({postgres:'connected',redis:await redis.ping(),venues:await db.venue.count(),courts:await db.court.count(),slots:await db.slot.count()}));
  } finally {await redis.quit(); await db.$disconnect();}
})().catch(error => {console.error(error.message);process.exitCode=1;});
