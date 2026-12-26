export function generateCaptionClientSide(params: {
  businessName: string;
  topic: string;
  concise?: boolean;
}): string {
  const brand = params.businessName || 'Paanagam — The Karupatti Coffee';
  if (params.concise) return params.topic.trim() + ' · ' + brand + ' (பானகம்)\n\n#Paanagam';
  const topic =
    params.topic.trim() ||
    'Freshly brewed authentic Karupatti Filter Coffee & traditional palm jaggery snacks';
  return `☕✨ ${topic} at ${brand} (பானகம்)!\n\nBrewed fresh with organic palm jaggery (கருப்பட்டி) and served with warm traditional hospitality. Tag your coffee buddy and drop by this evening!\n\n#Paanagam #KarupattiCoffee #FilterCoffee #TamilNaduFoodies #TraditionalTaste #CoffeeLovers`;
}
