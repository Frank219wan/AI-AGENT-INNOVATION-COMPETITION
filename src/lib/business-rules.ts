/** Competition prototype policy. See docs/BUSINESS_RULES.md before changing. */
export interface WeeklyHours {
  readonly monday: readonly { readonly open: string; readonly close: string }[];
  readonly tuesday: readonly {
    readonly open: string;
    readonly close: string;
  }[];
  readonly wednesday: readonly {
    readonly open: string;
    readonly close: string;
  }[];
  readonly thursday: readonly {
    readonly open: string;
    readonly close: string;
  }[];
  readonly friday: readonly { readonly open: string; readonly close: string }[];
  readonly saturday: readonly {
    readonly open: string;
    readonly close: string;
  }[];
  readonly sunday: readonly { readonly open: string; readonly close: string }[];
}

export interface ConfigurableStationSettings {
  name: string;
}

export const DEFAULT_STATION_SETTINGS = {
  name: "Demo Parcel Station",
  operatingHours: {
    monday: [{ open: "14:00", close: "17:00" }],
    tuesday: [{ open: "14:00", close: "17:00" }],
    wednesday: [{ open: "14:00", close: "17:00" }],
    thursday: [{ open: "14:00", close: "17:00" }],
    friday: [{ open: "14:00", close: "17:00" }],
    saturday: [{ open: "14:00", close: "17:00" }],
    sunday: [{ open: "14:00", close: "17:00" }],
  },
} satisfies { name: string; operatingHours: WeeklyHours };

export const COMPETITION_RULES = {
  station: {
    timezone: "Asia/Kuala_Lumpur",
    stationCount: 1,
    serviceCounterCount: 1,
    remoteIssuanceAllowed: true,
    operatingDateRollover: "local_midnight",
    dailyPrefix: "A",
    minimumNumberDigits: 3,
    noCrossDayCarryover: true,
    // Defaults only: a Manager sets the live daily window (Business Rules v1.2).
    openingTime: "14:00",
    closingTime: "17:00",
    expireUnfinishedAtClosing: true,
    historicalTicketsRetained: true,
  },
  queue: {
    discipline: "fifo",
    activeStatuses: ["waiting", "called"],
    terminalStatuses: ["cancelled", "skipped", "completed", "expired"],
    allowedTransitions: [
      { from: "waiting", action: "call_next", to: "called" },
      { from: "waiting", action: "cancel", to: "cancelled" },
      { from: "called", action: "recall", to: "called" },
      { from: "called", action: "complete", to: "completed" },
      { from: "called", action: "skip", to: "skipped" },
      { from: "waiting", action: "expire", to: "expired" },
      { from: "called", action: "expire", to: "expired" },
    ],
    automaticSkip: false,
    recallResetsNoShowTimer: false,
    // Default grace period; a Manager may set 60-600 s (Business Rules v1.3).
    noShowTimeoutSeconds: 180,
    noShowTimeoutMinSeconds: 60,
    noShowTimeoutMaxSeconds: 600,
    maximumActiveTicketsPerBrowser: 1,
    maximumCalledTicketsPerStation: 1,
    approachingPeopleAheadThreshold: 3,
    stagingUpdateTargetSeconds: 3,
    disconnectedPollSeconds: 10,
  },
  identity: {
    browserCookieTtlDays: 30,
    serverGeneratedCredential: true,
    digestOnlyStorage: true,
    httpOnlyCookie: true,
    sameSiteCookieRequired: true,
    secureCookieInProduction: true,
  },
  rateLimits: {
    issuancePerBrowserPerMinute: 5,
    issuancePerStationPerMinute: 120,
    agentPerBrowserPerMinute: 10,
  },
  approval: { ttlSeconds: 120, singleUse: true, serverCreated: true },
  agent: {
    maxToolCallsPerRequest: 6,
    totalTimeoutSeconds: 30,
    waitEstimate: {
      maxRecentDurations: 20,
      minimumObservationsForMedian: 5,
      fallbackServiceMinutes: 2,
    },
    congestion: {
      normalFromWaiting: 5,
      highFromWaiting: 15,
      criticalFromWaiting: 30,
      analysisFromEstimatedMinutes: 30,
      analysisCooldownMinutes: 10,
    },
  },
  syntheticCapacity: {
    requiredConcurrentIssues: 20,
    extendedConcurrentIssues: 50,
    dailyVolume: 500,
    peakWaiting: 100,
  },
} as const;

export type CompetitionRules = typeof COMPETITION_RULES;
