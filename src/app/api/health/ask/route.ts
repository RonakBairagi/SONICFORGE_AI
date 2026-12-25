import { NextRequest, NextResponse } from 'next/server';
import { generateGeminiContent, getGeminiApiKey } from '@/lib/gemini';

export const dynamic = 'force-dynamic';

const RED_FLAG_REGEX =
  /\b(sudden hearing loss|lost hearing suddenly|coughing blood|hemoptysis|difficulty breathing|can't breathe|trouble swallowing|severe pain|ear bleeding|blood from ear|hoarse.*(week|month)|voice loss.*(week|month)|chest pain|emergency)\b/i;

const HEALTH_SYSTEM_INSTRUCTION = `You are a careful vocal-health and hearing-hygiene educational assistant inside SonicForge AI.

STRICT SAFETY & COMPLIANCE RULES:
1. Educational information ONLY. NEVER diagnose a medical condition, prescribe medications, recommend specific dosages, or claim a cure.
2. Always remind users briefly that persistent symptoms should be evaluated in person by a licensed physician, ENT (otolaryngologist), audiologist, or speech-language pathologist.
3. If the user describes sudden hearing loss, severe acute ear/throat pain, coughing blood, difficulty breathing/swallowing, or hoarseness lasting >2 weeks, place urgent medical consultation guidance first.
4. Keep guidance practical, evidence-informed, and concise (hydration, gentle warmups, vocal rest vs whispering, safe listening volumes and breaks).`;

function buildFallbackEducationalAnswer(question: string, hasRedFlag: boolean): string {
  const urgentPrefix = hasRedFlag
    ? 'URGENT CARE NOTICE: Symptoms such as sudden hearing loss, coughing blood, severe pain, difficulty breathing/swallowing, or hoarseness lasting over 2 weeks require prompt in-person evaluation by a licensed physician, ENT specialist, or local urgent-care service.\n\n'
    : '';

  const q = question.toLowerCase();
  if (q.includes('tinnitus') || q.includes('ringing') || q.includes('ear') || q.includes('headphone') || q.includes('loud')) {
    return `${urgentPrefix}General Hearing Hygiene Tips (Educational Only):
• Take regular 5–10 minute quiet ear breaks every 45–60 minutes of headphone or studio monitoring.
• Keep monitoring levels moderate—lower volume reduces ear fatigue and helps preserve transient/tonal judgement.
• For persistent ringing (tinnitus), ear fullness, or muffled hearing, schedule a hearing check with a qualified audiologist or ENT doctor.`;
  }

  return `${urgentPrefix}General Vocal Care Habits (Educational Only):
• Warm up gently (lip trills, light humming) before demanding singing sets or high passages.
• Hydrate consistently with plain water; dry vocal folds tire quickly.
• Avoid forcing volume over loud instruments—use balanced monitoring instead.
• Rest your voice quietly if fatigued rather than whispering (whispering can increase laryngeal tension).
• This is educational information, not a diagnosis; consult a licensed ENT or speech-language pathologist if discomfort or hoarseness persists beyond 2 weeks.`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { question?: string };
    const question = (body.question || '').trim().slice(0, 600);

    if (!question) {
      return NextResponse.json(
        { ok: false, error: 'Please enter a vocal care or hearing health question.' },
        { status: 400 }
      );
    }

    const redFlagTriggered = RED_FLAG_REGEX.test(question);

    if (!getGeminiApiKey()) {
      return NextResponse.json({
        ok: true,
        provider: 'educational_fallback',
        redFlagTriggered,
        answer: buildFallbackEducationalAnswer(question, redFlagTriggered),
      });
    }

    const res = await generateGeminiContent({
      systemInstruction: HEALTH_SYSTEM_INSTRUCTION,
      prompt: `Musician/singer question: "${question}"\n\nProvide clear, supportive educational guidance following all medical safety rules.`,
      temperature: 0.35,
      maxOutputTokens: 650,
      timeoutMs: 12000,
    });

    if (!res.ok || !res.text) {
      return NextResponse.json({
        ok: true,
        provider: 'educational_fallback',
        redFlagTriggered,
        notice: res.error,
        answer: buildFallbackEducationalAnswer(question, redFlagTriggered),
      });
    }

    return NextResponse.json({
      ok: true,
      provider: 'gemini',
      modelUsed: res.modelUsed,
      redFlagTriggered,
      answer: res.text,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to answer vocal-health question right now.',
      },
      { status: 500 }
    );
  }
}
