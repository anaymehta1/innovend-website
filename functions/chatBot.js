// InnoVend website assistant: a free, rules based FAQ bot (no AI service, no per message cost).
// It matches the visitor's words against topics below and answers from the same facts the
// public site states. Anything it cannot answer goes to Anay ("Talk to a person").
//
// Copy rules: no ice cream, service promise is "within 3 business days", no em dashes,
// no minimum contract term.

const QUICK = {
  free: 'Is it really free?',
  need: 'What do I need to provide?',
  how: 'How does it work?',
  areas: 'What areas do you serve?',
  request: 'Request a machine',
  human: 'Talk to a person',
};

const DEFAULT_QUICK = [QUICK.free, QUICK.how, QUICK.request, QUICK.human];

// Order matters: the first topic whose pattern matches wins.
const TOPICS = [
  {
    id: 'human',
    re: /\b(human|person|real (person|someone)|someone|agent|representative|rep\b|anay|talk to|speak (to|with)|call me|phone call)\b/i,
    action: 'human',
    text: "I'll get someone from our team for you right now. We usually reply within a few minutes during the day. If you need to step away, leave your phone number or email here and we will reach out.",
    quick: [],
  },
  {
    id: 'payment',
    re: /\b(card|cards|cash|coins?|apple pay|google pay|contactless|credit|debit|tap)\b/i,
    text: 'The machines take cash and coins, credit and debit cards, and contactless payments like Apple Pay and Google Pay.',
    quick: [QUICK.request],
  },
  {
    id: 'cost',
    re: /\b(free|cost|costs|price|pricing|pay|fee|fees|charge|charged|expensive|money|catch|commission|revenue|split|profit)\b/i,
    text: "Yes, it's completely free for your business. There is no cost to install, stock or maintain the machine, and no monthly fee. We buy products wholesale and the sales cover our costs, so there is nothing to bill you.",
    quick: [QUICK.need, QUICK.how, QUICK.request],
  },
  {
    id: 'need',
    re: /\b(provide|need from me|requirements?|require|outlet|power|electric|wifi|wi-fi|internet|space|room|footprint|size|dimensions?|how big)\b/i,
    text: 'Just the space, a standard power outlet and WiFi. We handle everything else: delivery, installation, stocking, cleaning and repairs. On the site visit we help pick the best spot.',
    quick: [QUICK.how, QUICK.request],
  },
  {
    id: 'how',
    re: /\b(how (does|do) (it|this|you) work|process|steps?|what happens|next|timeline|how long|how soon|when can)\b/i,
    text: 'It takes four steps: 1) fill out the short request form, 2) we contact you within 3 business days, 3) a quick site visit to choose the spot and the right machine, 4) we install, stock and look after it. You don\'t have to do the work, we do it all for you.',
    quick: [QUICK.request, QUICK.human],
  },
  {
    id: 'request',
    re: /\b(sign ?up|get started|start|request|apply|interested|want (one|a machine|it)|set ?up|install(ed)?|book|schedule|form)\b/i,
    action: 'request',
    text: "Great! The request form takes about two minutes, and we reach out within 3 business days to plan a quick site visit. I've opened it for you.",
    quick: [QUICK.need, QUICK.human],
  },
  {
    id: 'areas',
    re: /\b(area|areas|serve|service area|location|where|county|montgomery|rockville|gaithersburg|bethesda|germantown|potomac|clarksburg|olney|darnestown|silver spring|maryland|md)\b/i,
    text: 'We serve Montgomery County, Maryland, including Rockville, Gaithersburg, Bethesda, Germantown, Potomac and North Potomac. If you are nearby but not sure, ask us and we will let you know.',
    quick: [QUICK.request, QUICK.human],
  },
  {
    id: 'maintenance',
    re: /\b(restock|refill|stock|maintain|maintenance|clean|cleaning|repair|broken|break|jam|stuck|refund|issue|problem|fix|service)\b/i,
    text: 'We handle all of it: restocking on a schedule that fits you, cleaning, repairs and refunds. If something goes wrong, report it and we respond within 3 business days, with machine down issues first.',
    quick: [QUICK.how, QUICK.request],
  },
  {
    id: 'products',
    re: /\b(products?|snacks?|drinks?|beverages?|soda|chips|candy|healthy|healthier|water|energy|coffee|options|selection|choose|choice|items?|menu|what (goes|is) in)\b/i,
    text: 'You help choose the mix. Popular picks include Coca-Cola, Pepsi, Gatorade, Monster, water, Starbucks Frappuccino, Doritos, Takis, Goldfish, Snickers, KIND bars and other healthier options. We keep adjusting based on what your people actually buy.',
    quick: [QUICK.request, QUICK.human],
  },
  {
    id: 'machines',
    re: /\b(machines?|models?|touchscreen|combo|outdoor|weather|specialty|uv|sanitiz\w*|modern|new|look like)\b/i,
    text: 'We place modern machines with touchscreens and UV sanitization: snack machines (48 selections), cold drink machines (36 selections), snack and drink combos, fresh brew coffee, weather ready outdoor machines for pools and fields, and specialty machines for gyms, laundromats and car washes.',
    quick: [QUICK.free, QUICK.request],
  },
  {
    id: 'fit',
    re: /\b(fit|good for|right for|my business|type of business|gym|pool|salon|hotel|apartment|hoa|office|school|clinic|dealership|laundromat|car wash|doctor|dentist|hospital|church|library|traffic|customers|visitors)\b/i,
    text: "Machines do best anywhere people wait, work, work out or gather: offices, gyms, pools, salons, hotels, apartment buildings and HOA clubhouses, schools, medical offices, dealerships and car washes. A good rule of thumb is a steady stream of people every day. Want to tell me roughly how many people come through on a typical day?",
    quick: [QUICK.request, QUICK.human],
  },
  {
    id: 'trial',
    re: /\b(contract|commit|commitment|cancel|remove|take (it )?back|trial|try|not a good fit|don'?t like|obligation|lock(ed)? in)\b/i,
    text: "Love it, or we pick it up. If it isn't a good fit, let us know and we'll schedule a time to remove the machine.",
    quick: [QUICK.request, QUICK.human],
  },
  {
    id: 'insurance',
    re: /\b(insur\w*|liabilit\w*|damage|vandal\w*|theft|stolen|safe|safety|license\w*|legit|legitimate|trust)\b/i,
    text: "InnoVend is a local Montgomery County business and we own and look after the machine, so its upkeep is on us. For specific questions about insurance or paperwork, our team is happy to walk you through it.",
    quick: [QUICK.human],
  },
  {
    id: 'contact',
    re: /\b(email|e-mail|phone number|contact|reach you|call you|text you)\b/i,
    text: 'You can email hello@innovend.net, or leave your phone number or email right here and our team will reach out.',
    quick: [QUICK.human, QUICK.request],
  },
  {
    id: 'greeting',
    re: /^\s*(hi|hello|hey|yo|good (morning|afternoon|evening)|howdy|sup)\b[\s!.?]*$/i,
    text: "Hi there! I can answer questions about getting a free vending machine at your location, or get someone from our team for you. What would you like to know?",
    quick: DEFAULT_QUICK,
  },
  {
    id: 'thanks',
    re: /^\s*(thanks|thank you|thx|ty|ok|okay|cool|great|awesome|got it|sounds good|perfect)\b[\s!.?]*$/i,
    text: "You're welcome! Anything else I can help with?",
    quick: [QUICK.request, QUICK.human],
  },
];

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
const PHONE_RE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;

/**
 * Pick the assistant's answer to one visitor message.
 * Returns { text, quick, action?, topic, contact? }.
 *   action 'human'   : visitor wants a person (status becomes 'waiting', Anay is alerted)
 *   action 'request' : the widget opens the request form
 *   contact          : an email or phone the visitor left, saved on the chat
 */
function botReply(message, { misses = 0 } = {}) {
  const text = String(message || '').trim();
  const email = (text.match(EMAIL_RE) || [])[0];
  const phone = (text.match(PHONE_RE) || [])[0];
  if (email || phone) {
    return {
      topic: 'contact_left',
      contact: { ...(email ? { email } : {}), ...(phone ? { phone } : {}) },
      action: 'human',
      text: "Thanks! I've passed that to our team and we will reach out soon. Anything else I can answer in the meantime?",
      quick: [QUICK.free, QUICK.how],
    };
  }
  const hit = TOPICS.find((t) => t.re.test(text));
  if (hit) {
    return { topic: hit.id, text: hit.text, quick: hit.quick || DEFAULT_QUICK, ...(hit.action ? { action: hit.action } : {}) };
  }
  // Two misses in a row: stop guessing and bring in Anay.
  if (misses >= 1) {
    return {
      topic: 'fallback_human',
      action: 'human',
      text: "That one is best answered by our team. I've let them know you're here. You can also leave your phone number or email and we'll reach out.",
      quick: [],
    };
  }
  return {
    topic: 'fallback',
    text: "I'm not sure I caught that. I can answer questions about cost, what you need to provide, how it works, products and service areas, or get someone from our team for you.",
    quick: [QUICK.free, QUICK.need, QUICK.how, QUICK.human],
  };
}

module.exports = { botReply, QUICK, DEFAULT_QUICK };
