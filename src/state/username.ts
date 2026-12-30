import { chooseUsername, getUsername } from '../backend/client';
import { isSignedIn, useAccount } from './account';

/** Finds out what the signed-in user is called in the gallery. */
export async function loadUsername(): Promise<void> {
  const asked = useAccount.getState().user?.id;
  const username = await getUsername();
  // Somebody else may have signed in while the answer was on its way.
  const now = useAccount.getState();
  if (isSignedIn(now) && now.user?.id === asked) useAccount.setState({ username });
}

export async function saveUsername(name: string): Promise<void> {
  useAccount.setState({ username: await chooseUsername(name), naming: false });
}
