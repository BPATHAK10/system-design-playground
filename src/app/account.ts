/**
 * Signing in, out and up from the account page, and the line saying where
 * your data stands.
 */
import {
  changePassword,
  currentAccount,
  recoverAccount,
  signIn,
  signOut,
  signUp,
  syncState,
} from '../ui/userStore.ts';
import { renderAccount } from '../ui/account.ts';
import { autosave } from './boards.ts';
import { setAccountOpen } from './pages.ts';
import { setText } from '../ui/dom.ts';
import { showToast, toastShowing } from './toast.ts';
import { session } from './state.ts';

const accountContent = document.querySelector<HTMLElement>('#account-content')!;
const accountOpenButton = document.querySelector<HTMLElement>('#account-open')!;
const dataStatus = document.querySelector<HTMLElement>('#data-status')!;

export function showAccountPage(): void {
  session.accountShownFor = currentAccount();
  renderAccount(accountContent, accountActions);
}

function whileBusy<A extends unknown[], R>(
  work: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args) => {
    session.accountBusy = true;
    try {
      return await work(...args);
    } finally {
      session.accountBusy = false;
      session.accountShownFor = currentAccount();
    }
  };
}
const accountActions = {
  account: currentAccount,
  signIn: whileBusy(signIn),
  signUp: whileBusy(signUp),
  recover: whileBusy(recoverAccount),
  changePassword,
  signOut: async () => {
    autosave();
    session.signingOut = true;
    try {
      await signOut();
    } catch (problem) {
      // Still signed in: keep saving the board.
      session.signingOut = false;
      throw problem;
    }
    location.replace(location.pathname);
  },
};
accountOpenButton.addEventListener('click', () => setAccountOpen(true));
document
  .querySelector('#account-close')!
  .addEventListener('click', () => setAccountOpen(false));

const GUEST_HINT_KEY = 'sdp:guest-hint';
const GUEST_HINT_AFTER_MS = 20_000;

/** Where your notes, rules and progress stand: synced, or only here. */
export function showDataStatus(): void {
  const status = syncState();
  const account = currentAccount();
  dataStatus.textContent =
    status.state === 'synced'
      ? `Synced to ${account} at ${new Date(status.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
      : status.state === 'syncing'
        ? 'Syncing…'
        : status.state === 'signed-out'
          ? 'Saved in this browser only. Sign in to sync across your devices.'
          : 'Saved in this browser only: no server to sync with right now.';
  setText(accountOpenButton, account ? account : 'Sign in');
  accountOpenButton.title = account ? 'Your account' : 'Sign in to sync';
  // Once, a little after a guest first arrives (not over the first screen):
  // progress stays in this browser.
  if (status.state === 'signed-out' && !localStorage.getItem(GUEST_HINT_KEY)) {
    localStorage.setItem(GUEST_HINT_KEY, 'shown');
    window.setTimeout(() => {
      if (toastShowing() || currentAccount()) return;
      showToast(
        'Your progress is saved in this browser. Sign in (top of the sidebar) to sync it across devices.',
      );
    }, GUEST_HINT_AFTER_MS);
  }
}
