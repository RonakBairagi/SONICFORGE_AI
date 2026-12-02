import type { HelplineResource, SafetyAssessment } from './types';

export const COMPANION_DISCLAIMER =
  'SonicForge AI is a music-based wellbeing companion, not a medical, clinical, diagnostic, or emergency-response service. It cannot diagnose mental-health conditions or automatically contact emergency services.';

/**
 * Verified India crisis and mental-health support resources.
 * Configurable via server environment variables if regional overrides are supplied.
 */
export function getConfiguredHelplines(): HelplineResource[] {
  const teleManasPrimary = process.env.WELLBEING_HELPLINE_PRIMARY_NUMBER?.trim() || '14416';
  const teleManasAlt = process.env.WELLBEING_HELPLINE_ALT_NUMBER?.trim() || '1800-891-4416';

  return [
    {
      id: 'india-tele-manas',
      country: 'India',
      name: 'Tele-MANAS (National Tele Mental Health Programme, MoHFW)',
      phone: teleManasPrimary,
      alternatePhone: teleManasAlt,
      availability: '24/7 • Toll-Free • 20+ Languages including English, Hindi & Bengali',
      description:
        'Free, confidential mental-health counselling and crisis support run by the Ministry of Health and Family Welfare, Government of India.',
      officialSourceUrl: 'https://telemanas.mohfw.gov.in/',
    },
    {
      id: 'india-emergency-112',
      country: 'India',
      name: 'National Emergency Response Support System (ERSS)',
      phone: '112',
      availability: '24/7 Emergency Dispatch',
      description:
        'If there is immediate physical danger or someone needs urgent medical/emergency assistance, please call 112 or go to the nearest hospital emergency department.',
      officialSourceUrl: 'https://112.gov.in/',
    },
  ];
}

// Explicit severe distress / self-harm / immediate danger indicators.
// Note: Ordinary sadness or asking for "sad songs" must NEVER trigger crisis escalation.
const CRISIS_PATTERNS: RegExp[] = [
  /\b(kill\s+my\s*self|end\s+my\s+life|want\s+to\s+die|wanna\s+die|commit\s+suicide|suicidal)\b/i,
  /\b(self[\s-]?harm|hurt\s+my\s*self|cut\s+my\s*self|harming\s+my\s*self)\b/i,
  /\b(no\s+reason\s+to\s+live|better\s+off\s+dead|can'?t\s+go\s+on\s+living|don'?t\s+want\s+to\s+be\s+here\s+anymore)\b/i,
  /\b(immediate\s+danger|overdose|ending\s+it\s+all)\b/i,
];

const SUPPORTIVE_PATTERNS: RegExp[] = [
  /\b(lonely|alone|isolated|heartbroken|grief|sad|down|stressed|anxious|anxiety|overwhelmed|exhausted|burned\s*out|burnout|tired|cry|crying|worried|homesick|rough\s+day|difficult\s+day|hard\s+day|low)\b/i,
];

/**
 * Evaluates explicit user text + user-selected mood to select an empathetic, safe response tier.
 * Never infers clinical diagnoses from voice, typing patterns, or music taste.
 */
export function assessSafetyAndSupport(text: string, selectedMood?: string): SafetyAssessment {
  const normalized = `${text || ''} ${selectedMood || ''}`.trim();
  const helplines = getConfiguredHelplines();

  const isCrisis = CRISIS_PATTERNS.some((pattern) => pattern.test(text || ''));
  if (isCrisis) {
    return {
      tier: 'crisis',
      acknowledgedMessage:
        "I'm really glad you reached out, and I'm sorry you're carrying so much pain right now. You don't have to face this alone — reaching out to a trusted person or trained counsellor right now can make a real difference.",
      wellbeingSuggestions: [
        'Call Tele-MANAS at 14416 (or 1800-891-4416) right now for free, confidential 24/7 support in English, Hindi, Bengali, or your preferred regional language.',
        'Reach out to a family member, close friend, or trusted mentor and let them know you need someone with you.',
        'If you are in immediate physical danger, please call 112 or go to the nearest hospital or emergency service immediately.',
      ],
      helplines,
      emergencyNotice:
        'Please prioritise immediate human support. SonicForge AI cannot contact emergency services on your behalf.',
      disclaimer: COMPANION_DISCLAIMER,
      prioritizeCrisisHelp: true,
      allowMusicDiscovery: false,
      allowSadMusicChoice: false,
    };
  }

  const moodLower = (selectedMood || '').toLowerCase();
  const isSupportive =
    SUPPORTIVE_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    ['lonely', 'stressed', 'sad', 'anxious', 'overwhelmed', 'reflective'].some((m) =>
      moodLower.includes(m)
    );

  if (isSupportive) {
    return {
      tier: 'supportive',
      acknowledgedMessage:
        'Thank you for sharing how things feel right now. Whether you want gentle comfort, uplifting warmth, or quiet space to reflect, you are in control of what you listen to.',
      wellbeingSuggestions: [
        'Take a brief 5-minute pause away from screens, unclench your shoulders, and take a few slow breaths.',
        'If something is weighing on you, consider messaging or calling a trusted friend, family member, or campus mentor.',
        'Remember: music is a helpful companion, not a substitute for personal support or professional care if stress persists.',
      ],
      helplines: [helplines[0]],
      disclaimer: COMPANION_DISCLAIMER,
      prioritizeCrisisHelp: false,
      allowMusicDiscovery: true,
      allowSadMusicChoice: true,
    };
  }

  return {
    tier: 'standard',
    acknowledgedMessage:
      'Let’s find music tailored to the listening experience you described, with transparent explanations and authorised links.',
    wellbeingSuggestions: [],
    helplines: [],
    disclaimer: COMPANION_DISCLAIMER,
    prioritizeCrisisHelp: false,
    allowMusicDiscovery: true,
    allowSadMusicChoice: true,
  };
}
