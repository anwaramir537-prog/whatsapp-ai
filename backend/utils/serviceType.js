// Service/digital vs physical product pehchan (2026-12-28 retest:
// website service par bot quantity/parcel/delivery address maang raha
// tha). Universal: seller ke apne product ke naam/category/keywords/
// description se faisla hota hai, koi sample dataset hardcode nahi.
// Physical seller (suit/shoes) par ye false rehta hai, parcel flow
// waisa hi chalta hai.
// Har qisam ki service: web, salon, tailor, clinic, tuition, repair...
// Faisla seller ke apne product data se; naam mein service lafz na ho
// to category/keywords/description ya seller ka apna type flag dekho.
const SERVICE_WORDS = /\b(service|services|appointment|booking|session|consultation|consultancy|course|training|tuition|classes|repair|installation|cleaning|salon|parlour|parlor|tailor|stitching|silai|clinic|dental|therapy|treatment|facial|haircut|makeup|mehndi|catering|photography|videography|plumbing|electrician|mechanic|rental|membership|subscription|design|designing|software|hosting|domain|seo|website|web\s?site|app\s?development|web\s?development|online\s?class|marketing)\b/i;

function isServiceProduct(product) {
  if (!product) return false;
  if (product.isService === true || product.service === true) return true;
  const type = String(product.type || product.kind || '').toLowerCase();
  if (['service', 'digital', 'appointment', 'booking'].includes(type)) return true;
  if (['product', 'physical', 'goods'].includes(type)) return false;
  const text = [product.name, product.category, product.keywords, product.description]
    .filter(Boolean).join(' ');
  return SERVICE_WORDS.test(text);
}

module.exports = { isServiceProduct, SERVICE_WORDS };
