// Service/digital vs physical product pehchan (2026-12-28 retest:
// website service par bot quantity/parcel/delivery address maang raha
// tha). Universal: seller ke apne product ke naam/category/keywords/
// description se faisla hota hai, koi sample dataset hardcode nahi.
// Physical seller (suit/shoes) par ye false rehta hai, parcel flow
// waisa hi chalta hai.
const SERVICE_WORDS = /\b(website|web\s?site|service|services|demo|design|designing|course|training|consultation|consultancy|software|app\s?development|web\s?development|online\s?class|classes|tuition|repair|installation|hosting|domain|seo|marketing\s?service)\b/i;

function isServiceProduct(product) {
  if (!product) return false;
  const text = [product.name, product.category, product.keywords, product.description]
    .filter(Boolean).join(' ');
  return SERVICE_WORDS.test(text);
}

module.exports = { isServiceProduct, SERVICE_WORDS };
