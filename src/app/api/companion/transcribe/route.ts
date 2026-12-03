import { NextResponse } from 'next/server';
import {
  getSpeechProviderStatus,
  transcribeAudioBuffer,
} from '@/lib/companion/speech-adapter';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

export async function GET() {
  const status = getSpeechProviderStatus();
  return NextResponse.json({
    success: true,
    ...status,
  });
}

export async function POST(req: Request) {
  try {
    const providerStatus = getSpeechProviderStatus();
    if (!providerStatus.configured) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'STT_NOT_CONFIGURED',
          error:
            'Server-side Whisper/STT is not configured. Add GROQ_API_KEY, OPENAI_API_KEY, or DEEPGRAM_API_KEY in your environment, or use Browser Voice / text input.',
          ...providerStatus,
        },
        { status: 503 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'INVALID_FORM_DATA',
          error: 'Expected multipart form-data with an audio file field.',
        },
        { status: 400 }
      );
    }

    const fileEntry = formData.get('audio') || formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'MISSING_AUDIO_FILE',
          error: 'Audio recording is required.',
        },
        { status: 400 }
      );
    }

    if (fileEntry.size === 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'EMPTY_AUDIO',
          error: 'Recorded audio was empty. Please speak for at least a second.',
        },
        { status: 400 }
      );
    }

    if (fileEntry.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'AUDIO_TOO_LARGE',
          error: 'Audio upload exceeds the 10 MB limit.',
        },
        { status: 413 }
      );
    }

    const mimeType = fileEntry.type || 'audio/webm';
    if (!mimeType.startsWith('audio/') && !mimeType.includes('webm') && !mimeType.includes('ogg')) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'UNSUPPORTED_MEDIA_TYPE',
          error: 'Uploaded file must be an audio recording.',
        },
        { status: 400 }
      );
    }

    const languageHint = typeof formData.get('language') === 'string'
      ? (formData.get('language') as string)
      : 'auto';

    const arrayBuffer = await fileEntry.arrayBuffer();
    const result = await transcribeAudioBuffer({
      buffer: Buffer.from(arrayBuffer),
      mimeType,
      fileName: fileEntry.name || 'voice-command.webm',
      languageHint,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          errorCode: result.errorCode || 'STT_FAILED',
          error: result.error || 'Speech transcription failed.',
          provider: result.provider,
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      provider: result.provider,
      transcript: result.transcript,
      detectedLanguage: result.detectedLanguage,
    });
  } catch (error) {
    console.error('[Companion Transcribe API] Error:', error);
    return NextResponse.json(
      {
        success: false,
        errorCode: 'TRANSCRIBE_INTERNAL_ERROR',
        error: 'Unable to process audio transcription right now.',
      },
      { status: 500 }
    );
  }
}
