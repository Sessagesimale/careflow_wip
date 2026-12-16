import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';
import { getRawSettingsRecord } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { mode, apiKeyOverride, imageBase64, mimeType, rawText } = body as {
      mode: 'TEST_CONNECTION' | 'SCAN_PRESCRIPTION';
      apiKeyOverride?: string;
      imageBase64?: string;
      mimeType?: string;
      rawText?: string;
    };

    const rawSettings = await getRawSettingsRecord();
    const apiKey =
      apiKeyOverride?.trim() ||
      rawSettings.geminiApiKey?.trim() ||
      process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'Chiave API Gemini mancante. Inserisci la tua chiave gratuita Google AI Studio nelle Impostazioni.',
        },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    if (mode === 'TEST_CONNECTION') {
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: 'Rispondi solo con OK.',
      });
      return NextResponse.json({
        ok: true,
        reply: res.text?.trim() || 'OK',
      });
    }

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
      {
        text:
          'Estrai i dati strutturati della prescrizione o foglio terapeutico scritto a mano/stampato per precompilare una regola CareFlow. ' +
          'Usa formato orari 24h HH:mm. Per macroFrequency scegli tra EVERY_MONTH, ALTERNATE_MONTHS, ON_OFF_CYCLE, ALTERNATE_WEEKS, FIXED_DURATION, AS_NEEDED.',
      },
    ];

    if (imageBase64 && mimeType) {
      parts.push({
        inlineData: {
          data: imageBase64,
          mimeType,
        },
      });
    }
    if (rawText) {
      parts.push({ text: `Testo prescrizione: ${rawText}` });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: parts,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING, description: 'Nome del farmaco o integratore' },
            dosageStrength: { type: Type.STRING, description: 'Es. 200 mg, 1000 UI' },
            dosageForm: {
              type: Type.STRING,
              enum: ['compresse', 'bustine', 'gocce', 'fiale'],
            },
            unitsPerDose: { type: Type.NUMBER },
            unitsPerPack: { type: Type.INTEGER },
            intakeNote: {
              type: Type.STRING,
              enum: [
                'A_STOMACO_VUOTO',
                'A_STOMACO_PIENO',
                'PRIMA_DI_DORMIRE',
                'LONTANO_DA_ALTRI',
              ],
            },
            macroFrequency: {
              type: Type.STRING,
              enum: [
                'EVERY_MONTH',
                'ALTERNATE_MONTHS',
                'ON_OFF_CYCLE',
                'ALTERNATE_WEEKS',
                'FIXED_DURATION',
                'AS_NEEDED',
              ],
            },
            cycleDaysOn: { type: Type.INTEGER },
            cycleDaysOff: { type: Type.INTEGER },
            fixedDurationDays: { type: Type.INTEGER },
            doseTimes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Orari in formato 24h HH:mm, es. ["08:00", "20:00"]',
            },
            confidenceNote: {
              type: Type.STRING,
              description: 'Breve nota da verificare con attenzione prima del salvataggio',
            },
          },
          required: ['name', 'dosageForm', 'unitsPerDose', 'macroFrequency', 'doseTimes'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return NextResponse.json({ extracted: parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Errore scansione Gemini AI';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
