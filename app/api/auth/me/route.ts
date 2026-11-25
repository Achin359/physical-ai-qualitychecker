import { currentUser } from '@/lib/auth';
import { json } from '@/lib/api';

export async function GET() {
  const u = await currentUser();
  return u ? json({ user: u }) : json({ error: 'Not signed in.' }, 401);
}
