/**
 * Every string a user can see or hear (including screen-reader labels), in one place.
 *
 * When Bangla is added, this object becomes one of two translations behind the same
 * `Strings` type, and no screen changes. Strings that contain a value are functions,
 * so a translation can put the value wherever its grammar needs it.
 *
 * Maps keyed by an enum are typed `Record<Enum, string>`: adding a new end reason or
 * registration state fails to compile until it has a message here. The user never
 * sees an enum name.
 */
import type { ApiErrorKind } from '../api/ApiClient';
import type { CallEndReason, RegistrationState, RemoteEndReason } from '../call/types';
import type { LocationProblem } from '../geo/locationGate';
import type { ReadinessItemId } from '../lib/callReadiness';

/** A scripted outcome in the demo tool: a remote end reason, or a normal connected call. */
export type DemoOutcome = RemoteEndReason | 'connects';

export const strings = {
  appName: 'Sonjog Call',

  dialPad: {
    placeholder: 'Enter a number',
    callButton: 'Call',
    backspace: 'Delete',
    backspaceHint: 'Long press to clear the number',
    zeroHint: 'Long press for plus',
    /** Screen-reader names for the keys. */
    keyLabels: {
      '0': 'Zero',
      '1': 'One',
      '2': 'Two',
      '3': 'Three',
      '4': 'Four',
      '5': 'Five',
      '6': 'Six',
      '7': 'Seven',
      '8': 'Eight',
      '9': 'Nine',
      '*': 'Star',
      '#': 'Hash',
    } as const,
  },

  /** Sign-in screen. The identifier is an email or the user's Sonjog number. */
  signIn: {
    title: 'Sign in',
    intro: 'Use the email or Sonjog number and the password Sonjog gave you.',
    identifierLabel: 'Email or Sonjog number',
    passwordLabel: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    submit: 'Sign in',
    submitting: 'Signing in…',
    /** Debug builds with the fake backend only: the sample account. */
    demoHint: 'Demo: 09600000000 / demo1234',
    /** Why sign-in failed. One plain sentence per reason; never a status code. */
    errors: {
      invalidCredentials: 'The email, number or password is wrong.',
      accountDisabled: 'This account is turned off. Please contact Sonjog.',
      notSubscriber: "This account can't use the app. Sign in with a customer account.",
      sessionExpired: "Couldn't finish signing in. Please try again.",
      badRequest: 'Something went wrong. Please try again.',
      network: 'No internet connection. Check your connection and try again.',
      timeout: "Sonjog didn't answer in time. Please try again.",
      server: "Sonjog's server has a problem. Please try again in a few minutes.",
      unexpected: 'Something went wrong. Please try again.',
    } satisfies Record<ApiErrorKind, string>,
  },

  /** Registration indicator on the dial pad: answers "can people reach me right now". */
  registration: {
    registered: 'Ready',
    registering: 'Connecting…',
    retrying: 'Reconnecting…',
    failed: "Can't connect",
    unregistered: 'Offline',
  } satisfies Record<RegistrationState, string>,

  call: {
    /** Small line above the avatar: this is an app-to-app call, not a phone-network call. */
    kind: 'Sonjog call',
    calling: 'Connecting…',
    ringing: 'Ringing…',
    hangUp: 'End call',
    /** Toggle names. They stay the same in both states; the state is shown by the button itself. */
    mute: 'Mute',
    speaker: 'Speaker',
    /** Badge under the timer while the microphone is off. */
    mutedBadge: 'Muted',
    /** Screen-reader hint on Mute before the call connects. */
    muteUnavailableHint: 'Available once the call connects',
    /** Screen-reader text for the running timer. */
    durationLabel: (duration: string) => `Call duration ${duration}`,
  },

  /** Shown for about two seconds when a call ends. One plain sentence per reason. */
  endReason: {
    hungUp: 'Call ended',
    cancelled: 'Call cancelled',
    declined: 'Call declined',
    busy: 'Busy on another call',
    noAnswer: 'No answer',
    unreachable: "Couldn't reach this phone. It may be off or offline.",
    notACustomer: "This number isn't on Sonjog",
    networkLost: 'Call dropped. Connection lost.',
    failed: 'Call failed. Please try again.',
  } satisfies Record<CallEndReason, string>,

  /** Incoming-call screen. */
  incoming: {
    /** Small line above the avatar. */
    kind: 'Incoming Sonjog call',
    ringing: 'Ringing…',
    /** After Accept, while waiting for the call to connect. */
    answering: 'Connecting…',
    accept: 'Accept',
    decline: 'Decline',
    /** When the caller's number is missing. */
    unknownNumber: 'Unknown number',
    /** Nobody answered, or the caller gave up before anyone did. */
    missed: 'Missed call',
    declined: 'Call declined',
    /** Accepted, but the call never arrived. */
    couldNotConnect: "Couldn't connect. The caller may have hung up.",
  },

  /**
   * End reasons that read differently on an incoming call that was never answered.
   * Any reason not listed here uses `endReason`.
   */
  incomingEndReason: {
    noAnswer: 'Missed call',
    cancelled: 'Missed call',
  } satisfies Partial<Record<CallEndReason, string>>,

  /**
   * Why a call cannot go ahead under the Bangladesh-only rule (src/geo/locationGate.ts).
   * `action` is the button that fixes it; null when nothing in the phone can.
   */
  location: {
    checking: 'Checking your location…',
    cancel: 'Cancel',
    ok: 'OK',
    problems: {
      permissionDenied: {
        title: 'Location needed',
        message: 'Sonjog Call works only in Bangladesh, so it needs your location to make or answer calls.',
        action: 'Allow',
      },
      permissionBlocked: {
        title: 'Location needed',
        message:
          'Sonjog Call works only in Bangladesh, so it needs your location to make or answer calls. Allow location for Sonjog Call in Settings, then try again.',
        action: 'Open settings',
      },
      serviceOff: {
        title: 'Turn on location',
        message: 'Turn on your phone’s location to make or answer calls.',
        action: 'Turn on',
      },
      noFix: {
        title: 'Location not found',
        message: 'Your phone could not find your location. Move near a window or outdoors, then try again.',
        action: 'Try again',
      },
      mocked: {
        title: 'Location not accepted',
        message: 'A fake-location app is active. Turn it off to make or answer calls.',
        action: null,
      },
      outsideBangladesh: {
        title: 'Outside Bangladesh',
        message: 'You are outside Bangladesh. Sonjog Call can be used only in Bangladesh.',
        action: null,
      },
    } satisfies Record<LocationProblem, { title: string; message: string; action: string | null }>,
  },

  /**
   * Call settings: the phone settings an incoming call depends on. Plain words for
   * people who never open Android settings; each line says what goes wrong without it.
   */
  callSettings: {
    title: 'Call settings',
    back: 'Back',
    /** Dial pad button, and its screen-reader name when something needs attention. */
    open: 'Call settings',
    openNeedsAction: 'Call settings. Some settings need your attention.',
    intro: 'So your phone rings for Sonjog calls, even when the app is closed or the screen is locked.',
    optionalHeading: 'Optional',
    optionalIntro: 'Calls work without these.',
    xiaomiHeading: 'Also on Xiaomi, Redmi and POCO phones',
    xiaomiIntro: "These phones can stop calls from ringing. We can't check these settings for you, so please check each one once.",
    turnOn: 'Turn on',
    openSettings: 'Open',
    statusOk: 'On',
    statusNeedsAction: 'Off',
    statusUnknown: 'Check once',
    items: {
      notifications: {
        title: 'Notifications',
        description: 'Without this, incoming calls are not shown.',
      },
      fullScreen: {
        title: 'Full-screen calls',
        description: 'Shows the call over the lock screen, not just as a small notification.',
      },
      microphone: {
        title: 'Microphone',
        description: 'So the other person can hear you.',
      },
      bluetooth: {
        title: 'Bluetooth headsets',
        description: 'Lets you talk through earbuds or a Bluetooth headset. Android calls this "Nearby devices".',
      },
      xiaomiAutostart: {
        title: 'Autostart',
        description: 'Turn on Sonjog Call, so a call can wake the app.',
      },
      xiaomiPopups: {
        title: 'Lock screen and pop-ups',
        description: 'Allow "Show on Lock screen" and "Display pop-up windows while running in the background".',
      },
      xiaomiBattery: {
        title: 'Battery saver',
        description: 'Choose "No restrictions", so calls still ring on battery.',
      },
    } satisfies Record<ReadinessItemId, { title: string; description: string }>,
    /** The signed-in account, and sign-out. */
    account: {
      heading: 'Account',
      signedInAs: (number: string) => `Signed in as ${number}`,
      signOut: 'Sign out',
      signingOut: 'Signing out…',
      confirmTitle: 'Sign out?',
      confirmMessage: "This phone won't ring for your Sonjog calls until you sign in again.",
      confirmCancel: 'Cancel',
      confirmSignOut: 'Sign out',
      /** Signing out needs the internet: otherwise this phone keeps ringing for the account. */
      failed: "Couldn't sign out. Check your internet connection and try again.",
    },
  },

  /** A call that connected and then ended normally also shows how long it lasted. */
  endedWithDuration: (message: string, duration: string) => `${message} · ${duration}`,

  /**
   * Demo tool. Visible only with the fake service; never part of the product.
   * Worded so nobody watching a screen share mistakes it for a feature.
   */
  demo: {
    title: 'Demo tool · not part of the app',
    open: 'Open demo tool',
    close: 'Close demo tool',
    /** Shown on the demo bar while a non-default outcome is scripted. */
    nextCallSummary: (outcome: string) => `Next call: ${outcome}`,
    nextCallHeading: 'Next call ends with',
    registrationHeading: 'Connection',
    incomingHeading: 'Incoming call',
    incomingNow: 'Call arrives now',
    incomingPushFirst: 'Push first, call after 3 s',
    incomingPushOnly: 'Push only, no call',
    failNextRegistration: 'Fail next connection',
    goOffline: 'Go offline',
    reconnect: 'Reconnect',
    outcomes: {
      connects: 'Connects normally',
      declined: 'Declined',
      busy: 'Busy',
      unreachable: 'Unreachable',
      noAnswer: 'No answer (30 s)',
      notACustomer: 'Not a customer',
      networkLost: 'Network lost',
      failed: 'Failed',
    } satisfies Record<DemoOutcome, string>,
  },
} as const;
