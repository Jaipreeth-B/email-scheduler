// Deletes ALL campaigns and emails, and empties the queue, in whatever database
// and Redis your backend/.env points to. Run with: npm run clean
import prisma, { disconnectDatabase } from './src/prismaClient';
import { emailQueue } from './src/queue/emailQueue';

async function cleanAll() {
  const { count } = await prisma.campaign.deleteMany(); // cascades to EmailJob
  console.log(`Deleted ${count} campaigns and their emails from the database.`);
  await emailQueue.obliterate({ force: true });
  console.log('Cleared all jobs from the Redis queue.');
}

cleanAll()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await emailQueue.close();
    await disconnectDatabase();
  });
