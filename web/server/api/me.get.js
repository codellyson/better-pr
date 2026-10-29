import { currentUser, isOwner } from '../utils/session.js';

export default defineEventHandler(async (event) => {
  const user = await currentUser(event);
  return { user: user ? { email: user.email, owner: isOwner(event, user) } : null };
});
