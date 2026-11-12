const {PrismaClient}=require('@prisma/client');
const db=new PrismaClient();
db.$queryRawUnsafe("SELECT current_setting('TIMEZONE') AS timezone, NOW()::timestamp AS local_now, (NOW() AT TIME ZONE 'UTC') AS utc_now").then(rows=>console.log(JSON.stringify({rows,node:new Date().toISOString()}))).finally(()=>db.$disconnect());
