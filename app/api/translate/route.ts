import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

export async function POST(request: NextRequest) {
  try {
    const { text, targetLanguage } = await request.json();

    if (!targetLanguage || targetLanguage === 'en') {
      return NextResponse.json({ success: true, translatedText: text });
    }

    const languageNames: { [key: string]: string } = {
      es: 'Spanish',
      zh: 'Chinese'
    };

    const targetLangName = languageNames[targetLanguage] || targetLanguage;

    // Translate using GPT-3.5-turbo (fast!)
    const response = await openai.chat.completions.create({
      model: 'gpt-3.5-turbo',
      messages: [
        {
          role: 'system',
          content: `Translate this JSON content to ${targetLangName}. Keep the EXACT same JSON structure. Only translate the values inside "outline", "summaries", and the "question" and "answer" fields in flashcards. Return valid JSON.`,
        },
        {
          role: 'user',
          content: text,
        },
      ],
      temperature: 0.3,
    });

    const translatedText = response.choices[0].message.content || text;

    return NextResponse.json({
      success: true,
      translatedText,
    });
  } catch (error: any) {
    console.error('Translation error:', error);
    return NextResponse.json(
      { error: error.message || 'Translation failed' },
      { status: 500 }
    );
  }
}