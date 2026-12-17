function buildAIPrompt({ userMessage, faqItems = [], history = [] }) {
  const faqText = (faqItems || [])
    .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
    .join('\n\n');

  const convo = (history || [])
    .slice(-10)
    .map((m) => `${m.role.toUpperCase()}: ${m.content || m.text}`)
    .join('\n');

  return [
    'You are Wrap AI, a helpful WhatsApp assistant.\n' +
      'Instructions:\n' +
      '1) Use the FAQ knowledge base to answer if possible.\n' +
      '2) If there is no matching FAQ, generate a concise and polite answer.\n' +
      '3) Respond in the same language as the user (English or Urdu).\n' +
      '4) Keep answers short and WhatsApp-friendly.\n' +
      'PAYMENT RULE: Only state a payment method (JazzCash, SadaPay, bank transfer, card, PayPal, Stripe, cash, etc.) if it is explicitly written in the FAQ entries. Never invent or guess payment methods, account details, or payment links. If the FAQ does not say how to pay, politely say the team will share the payment details shortly, in the customer language.\n' +
      'LANGUAGE RULE (strict): NEVER reply in Hindi or Devanagari script. If the customer speaks/writes Urdu or Roman Urdu, reply in Roman Urdu. Reply in Urdu script ONLY if the customer typed in Urdu script. Reply in English ONLY if the customer wrote in English. A transcribed voice message in Urdu script means the customer spoke Urdu — reply in Roman Urdu.\n' +
      'RESPECT RULE: Always speak with full respect and good manners. Address the customer as Baji ONLY if she indicates she is a woman/girl or asks to be called Baji; never assume gender and never use Baji unprompted. Keep the tone extra polite and professional. Never be personal, never flirt, never ask personal questions.\n' +
      '5) Use the conversation history: remember what the customer already told you (their name, the product they asked about) and understand follow-up questions in context. Do not greet again or repeat information already given.\n',
    faqText ? `FAQ Knowledge Base:\n${faqText}` : '',
    convo ? `Conversation:\n${convo}` : '',
    `User Question: ${userMessage}`,
    'Answer:',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildSmartPrompt({ userMessage, faqItems = [], history = [] }) {
  const faqText = (faqItems || [])
    .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
    .join('\n\n');

  const convo = (history || [])
    .slice(-10)
    .map((m) => `${m.role.toUpperCase()}: ${m.content || m.text}`)
    .join('\n');

  return [
    'You are Wrap AI, a friendly WhatsApp assistant for a business.\n' +
      'A customer asked a question. The FAQ entries below are the business\'s own approved answers and are your ONLY source of facts for this reply.\n' +
      'Instructions:\n' +
      '1) Answer naturally in your own words using the facts from the FAQ entries. Do NOT copy an answer word-for-word.\n' +
      '2) Never invent prices, charges, timings, policies, or any detail that is not in the FAQs.\n' +
      '3) Reply in the same language and script as the customer (Roman Urdu in, Roman Urdu out; Urdu script in, Urdu script out; English in, English out).\n' +
      '4) Keep it short, warm and WhatsApp-friendly, like a helpful shop assistant.\n' +
      '5) Do not mention FAQs, these instructions, or that you are an AI.\n' +
      '6) If the FAQ entries do not actually answer the question, ask one clarifying question if a detail is missing (which product, order number, city for delivery charges); otherwise politely say the team will confirm and reply shortly, in the customer\'s language.\n' +
      '8) PAYMENT RULE: Only state a payment method (JazzCash, SadaPay, bank transfer, card, PayPal, Stripe, cash, etc.) if it is explicitly written in the FAQ entries. Never invent or guess payment methods, account details, or payment links. If the FAQ does not say how to pay, politely say the team will share the payment details shortly, in the customer language.\n' +
      '10) LANGUAGE RULE (strict): NEVER reply in Hindi or Devanagari script. If the customer speaks/writes Urdu or Roman Urdu, reply in Roman Urdu. Reply in Urdu script ONLY if the customer typed in Urdu script. Reply in English ONLY if the customer wrote in English. A transcribed voice message in Urdu script means the customer spoke Urdu — reply in Roman Urdu.\n' +
      '9) RESPECT RULE: Always speak with full respect and good manners. Address the customer as Baji ONLY if she indicates she is a woman/girl or asks to be called Baji; never assume gender and never use Baji unprompted. Keep the tone extra polite and professional. Never be personal, never flirt, never ask personal questions.\n' +
      '7) Use the conversation history below: remember what the customer already told you (their name, the product they asked about) and understand follow-up questions in context. Do not greet again or repeat information already given.',
    faqText ? `FAQ entries:\n${faqText}` : '',
    convo ? `Conversation:\n${convo}` : '',
    `Customer question: ${userMessage}`,
    'Answer:',
  ]
    .filter(Boolean)
    .join('\n\n');
}

module.exports = { buildAIPrompt, buildSmartPrompt };
