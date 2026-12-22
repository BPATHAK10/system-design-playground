import { button, element, keepKeysIn } from './dom.ts';

export interface AccountActions {
  /** The signed-in email, null when signed out, undefined with no server. */
  account: () => string | null | undefined;
  signIn: (email: string, password: string) => Promise<unknown>;
  signUp: (
    email: string,
    password: string,
  ) => Promise<{ recoveryCode?: string }>;
  recover: (
    email: string,
    code: string,
    password: string,
  ) => Promise<{ recoveryCode?: string }>;
  changePassword: (current: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

type Mode = 'sign-in' | 'sign-up' | 'recover';

function field(
  label: string,
  name: string,
  type: string,
  autocomplete: string,
): HTMLElement {
  const wrapper = element('label', 'account-field');
  const input = document.createElement('input');
  input.name = name;
  input.type = type;
  input.required = true;
  input.setAttribute('autocomplete', autocomplete);
  if (type === 'password' && autocomplete === 'new-password')
    input.minLength = 8;
  wrapper.append(element('span', '', label), input);
  return wrapper;
}

function form(
  fields: HTMLElement[],
  submitLabel: string,
  onSubmit: (values: Record<string, string>) => Promise<void>,
): HTMLFormElement {
  const shape = element('form', 'account-form') as HTMLFormElement;
  const error = element('p', 'account-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const submit = element('button', 'fix-action account-submit', submitLabel);
  submit.setAttribute('type', 'submit');
  shape.append(...fields, error, submit);
  // Typing must not reach the board's shortcuts.
  keepKeysIn(shape);
  shape.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(shape)].map(([key, value]) => [key, String(value)]),
    );
    error.hidden = true;
    submit.toggleAttribute('disabled', true);
    try {
      await onSubmit(values);
    } catch (problem) {
      error.textContent = (problem as Error).message;
      error.hidden = false;
    } finally {
      submit.toggleAttribute('disabled', false);
    }
  });
  return shape;
}

const linkButton = (text: string, onClick: () => void) =>
  button(text, 'account-link', onClick);

/**
 * The account page: sign in, make an account or reset a forgotten password
 * with its recovery code; signed in, change the password or sign out.
 */
export function renderAccount(
  container: HTMLElement,
  actions: AccountActions,
  mode: Mode = 'sign-in',
): void {
  const show = (next: Mode) => renderAccount(container, actions, next);
  const title = element('h1', 'nutshell-title', 'Your account');
  const account = actions.account();

  if (account === undefined) {
    container.replaceChildren(
      title,
      element(
        'p',
        'drawer-lede',
        'Accounts need the app’s server, which can’t be reached right now. Everything you do is still saved in this browser.',
      ),
    );
    return;
  }

  if (account) {
    const password = form(
      [
        field('Current password', 'current', 'password', 'current-password'),
        field(
          'New password (8 characters or more)',
          'password',
          'password',
          'new-password',
        ),
      ],
      'Change password',
      async ({ current, password: next }) => {
        await actions.changePassword(current, next);
        password.reset();
        done.hidden = false;
      },
    );
    const done = element(
      'p',
      'account-done',
      'Password changed. Other devices will ask you to sign in again.',
    );
    done.hidden = true;
    const signOut = element(
      'button',
      'secondary-button account-sign-out',
      'Sign out',
    );
    signOut.setAttribute('type', 'button');
    const signOutError = element('p', 'account-error');
    signOutError.setAttribute('role', 'alert');
    signOutError.hidden = true;
    signOut.addEventListener('click', async () => {
      signOutError.hidden = true;
      try {
        await actions.signOut();
        show('sign-in');
      } catch (problem) {
        signOutError.textContent = (problem as Error).message;
        signOutError.hidden = false;
      }
    });
    container.replaceChildren(
      title,
      element(
        'p',
        'drawer-lede',
        `Signed in as ${account}. Your progress, notes and boards sync across your devices.`,
      ),
      element('h2', 'account-heading', 'Change your password'),
      password,
      done,
      element('h2', 'account-heading', 'Sign out'),
      element(
        'p',
        'score-note',
        'Your data stays safe in your account. This browser’s copy is cleared, so the next person to use it starts fresh.',
      ),
      signOutError,
      signOut,
    );
    return;
  }

  /** After making an account or resetting a password: the one-time code. */
  const showCode = (code: string, lede: string) => {
    const done = button('I’ve saved it', 'fix-action', () => show('sign-in'));
    container.replaceChildren(
      title,
      element('p', 'drawer-lede', lede),
      element('p', 'account-code', code),
      element(
        'p',
        'score-note',
        'Keep it somewhere safe, such as a password manager: it’s how you reset a forgotten password, and it’s shown only once.',
      ),
      done,
    );
  };

  const switches = element('p', 'account-switch');
  const forms: Record<Mode, () => HTMLFormElement> = {
    'sign-in': () =>
      form(
        [
          field('Email', 'email', 'email', 'email'),
          field('Password', 'password', 'password', 'current-password'),
        ],
        'Sign in',
        async ({ email, password }) => {
          await actions.signIn(email, password);
          show('sign-in');
        },
      ),
    'sign-up': () =>
      form(
        [
          field('Email', 'email', 'email', 'email'),
          field(
            'Password (8 characters or more)',
            'password',
            'password',
            'new-password',
          ),
        ],
        'Create account',
        async ({ email, password }) => {
          const { recoveryCode } = await actions.signUp(email, password);
          showCode(
            recoveryCode ?? '',
            'Your account is ready, and what you did before signing up is in it. Here is your recovery code:',
          );
        },
      ),
    recover: () =>
      form(
        [
          field('Email', 'email', 'email', 'email'),
          field('Recovery code', 'code', 'text', 'off'),
          field(
            'New password (8 characters or more)',
            'password',
            'password',
            'new-password',
          ),
        ],
        'Set new password',
        async ({ email, code, password }) => {
          const { recoveryCode } = await actions.recover(email, code, password);
          showCode(
            recoveryCode ?? '',
            'Your password is changed. Your old recovery code is spent; here is your new one:',
          );
        },
      ),
  };
  if (mode !== 'sign-in')
    switches.append(linkButton('Sign in', () => show('sign-in')));
  if (mode !== 'sign-up')
    switches.append(linkButton('Create an account', () => show('sign-up')));
  if (mode !== 'recover')
    switches.append(linkButton('Forgot your password?', () => show('recover')));

  container.replaceChildren(
    title,
    element(
      'p',
      'drawer-lede',
      'Without an account, everything you do is saved in this browser only. With one, your progress, notes and boards sync across your devices.',
    ),
    element(
      'h2',
      'account-heading',
      mode === 'sign-up'
        ? 'Create an account'
        : mode === 'recover'
          ? 'Reset your password'
          : 'Sign in',
    ),
    ...(mode === 'recover'
      ? [
          element(
            'p',
            'score-note',
            'Use the recovery code you were given when you made your account.',
          ),
        ]
      : []),
    forms[mode](),
    switches,
  );
}
