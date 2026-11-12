const {PrismaClient}=require('@prisma/client');
const Redis=require('ioredis');
const db=new PrismaClient();
const redis=new Redis(process.env.REDIS_URL,{lazyConnect:true,maxRetriesPerRequest:1});
(async()=>{try{await redis.connect();const [venues,courts,slots,pushTable,leftovers]=await Promise.all([db.venue.count(),db.court.count(),db.slot.count(),db.$queryRawUnsafe("SELECT to_regclass('\"PushDevice\"')::text AS table_name"),db.$queryRawUnsafe("SELECT datname FROM pg_database WHERE datname LIKE 'kheldim_push_test_%'")]);console.log(JSON.stringify({redis:await redis.ping(),venues,courts,slots,sharedPushSchema:pushTable[0].table_name,temporaryDatabases:leftovers.length}));}finally{await redis.quit();await db.$disconnect();}})().catch(()=>{console.error('Baseline connection check failed');process.exitCode=1});
