import { jsPDF } from 'jspdf';
import {
  PaymentMethod,
  PaymentSplit,
  Product,
  ProductModifier,
  ProductSizeVariant,
  ReceiptLanguage,
  Sale,
  SaleItem,
} from '../types/domain';
import { formatISTDate, formatISTTime } from '../utils/formatters';

export interface CartLineInput {
  product: Product;
  qty: number;
  selectedModifiers: ProductModifier[];
  sizeVariant?: ProductSizeVariant;
  substitutionOverrides?: Record<string, string>;
}

export interface CalculatedTotals {
  items: SaleItem[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export function resolveUnitPriceForSize(
  product: Product,
  sizeVariant?: ProductSizeVariant
): number {
  if (!sizeVariant || !product.sizeOptions || product.sizeOptions.length === 0) {
    return product.pricePaise;
  }
  const match = product.sizeOptions.find((s) => s.variant === sizeVariant);
  return match ? match.pricePaise : product.pricePaise;
}

function exactInteger(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid non-negative integer paise or quantity');
  return BigInt(value);
}
function safePaise(value: bigint): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Monetary overflow');
  return Number(value);
}
function percentBasisPoints(value: number): bigint {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!m) throw new Error('Percentage must have at most two decimal places');
  return BigInt(m[1]) * 100n + BigInt((m[2] || '').padEnd(2, '0'));
}
function roundedRatio(n: bigint, d: bigint): bigint {
  return (n + d / 2n) / d;
}

export function calculatePosTotals(
  lines: CartLineInput[],
  discountPercent = 0,
  loyaltyRedeemPaise = 0
): CalculatedTotals {
  let rawSubtotalPaise = 0;
  let totalTaxPaise = 0;

  const computedItems: SaleItem[] = lines.map(
    ({ product, qty, selectedModifiers, sizeVariant }) => {
      const basePrice = resolveUnitPriceForSize(product, sizeVariant);
      const modifierTotalPaise = selectedModifiers.reduce((acc, m) => acc + m.pricePaise, 0);
      const grossLinePaise = safePaise((exactInteger(basePrice) + exactInteger(modifierTotalPaise)) * exactInteger(qty));

      let netLinePaise = grossLinePaise;
      let taxPaise = 0;
      const rate = product.taxRatePercent;

      if (rate > 0) {
        if (product.taxInclusive) {
          netLinePaise = safePaise(roundedRatio(exactInteger(grossLinePaise) * 10000n, 10000n + percentBasisPoints(rate)));
          taxPaise = grossLinePaise - netLinePaise;
        } else {
          netLinePaise = grossLinePaise;
          taxPaise = safePaise(roundedRatio(exactInteger(grossLinePaise) * percentBasisPoints(rate), 10000n));
        }
      }

      rawSubtotalPaise = safePaise(exactInteger(rawSubtotalPaise) + exactInteger(netLinePaise));
      totalTaxPaise = safePaise(exactInteger(totalTaxPaise) + exactInteger(taxPaise));

      return {
        productId: product.id,
        name:
          sizeVariant && sizeVariant !== 'REGULAR'
            ? `${product.name} (${sizeVariant})`
            : product.name,
        tamilName: product.tamilName,
        qty,
        sizeVariant: sizeVariant || 'REGULAR',
        unitPricePaise: basePrice,
        modifierNames: selectedModifiers.map((m) => m.name),
        modifierIds: selectedModifiers.map((m) => m.id),
        modifierTotalPaise,
        taxRatePercent: rate,
        taxPaise,
        lineTotalPaise: netLinePaise + taxPaise,
        fifoCostPaise: 0,
        department: product.department,
      };
    }
  );

  const clampedPct = Math.max(0, Math.min(100, discountPercent));
  const pctDiscountPaise = safePaise(roundedRatio(exactInteger(rawSubtotalPaise) * percentBasisPoints(clampedPct), 10000n));
  const discountPaise = safePaise([exactInteger(rawSubtotalPaise), exactInteger(pctDiscountPaise) + exactInteger(Math.max(0, loyaltyRedeemPaise))].reduce((a,b)=>a<b?a:b));

  // Allocate the net discount by cumulative proportional rounding, preserving every paise.
  let cumulativeNet = 0n;
  let allocated = 0n;
  if (discountPaise > 0) {
    for (const item of computedItems) {
      const net = exactInteger(item.lineTotalPaise - item.taxPaise);
      cumulativeNet += net;
      const target = roundedRatio(cumulativeNet * exactInteger(discountPaise), exactInteger(rawSubtotalPaise));
      const lineDiscount = target - allocated;
      allocated = target;
      if (lineDiscount === 0n) continue;
      const discountedNet = net - lineDiscount;
      item.taxPaise = safePaise(roundedRatio(discountedNet * percentBasisPoints(item.taxRatePercent), 10000n));
      item.lineTotalPaise = safePaise(discountedNet + exactInteger(item.taxPaise));
    }
  }
  const adjustedTaxPaise = discountPaise === 0 ? totalTaxPaise : safePaise(computedItems.reduce((sum, item) => sum + exactInteger(item.taxPaise), 0n));
  const totalPaise = safePaise(exactInteger(rawSubtotalPaise - discountPaise) + exactInteger(adjustedTaxPaise));

  return {
    items: computedItems,
    subtotalPaise: rawSubtotalPaise,
    discountPaise,
    taxPaise: adjustedTaxPaise,
    totalPaise,
  };
}

export function validateSplitPayments(
  totalPaise: number,
  splits: PaymentSplit[],
  allowCredit = false
): { valid: boolean; paidPaise: number; paymentMethod: PaymentMethod; error?: string } {
  const paidPaise = splits.reduce((sum, s) => sum + Math.max(0, s.amountPaise), 0);
  if (splits.length === 0 && !allowCredit) {
    return {
      valid: false,
      paidPaise: 0,
      paymentMethod: 'CASH',
      error: 'At least one payment split is required.',
    };
  }
  if (!allowCredit && paidPaise < totalPaise) {
    return {
      valid: false,
      paidPaise,
      paymentMethod: 'SPLIT',
      error: `Payment short by ₹${((totalPaise - paidPaise) / 100).toFixed(2)}.`,
    };
  }
  const paymentMethod: PaymentMethod =
    splits.length === 0 ? 'CREDIT' : splits.length === 1 ? (splits[0].method === 'LOYALTY' ? 'SPLIT' : splits[0].method) : 'SPLIT';

  return { valid: true, paidPaise, paymentMethod };
}

export function isDuplicateSaleTx(existingSales: Sale[], txId: string): boolean {
  return existingSales.some((s) => s.txId === txId);
}

function rupeesStr(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function formatWhatsAppReceiptText(
  sale: Sale,
  language: ReceiptLanguage = 'bilingual'
): string {
  const dateStr = formatISTDate(sale.createdAt);
  const timeStr = formatISTTime(sale.createdAt);

  const itemized = sale.items
    .map((item) => {
      const label =
        language === 'ta'
          ? item.tamilName
          : language === 'en'
          ? item.name
          : `${item.name} / ${item.tamilName}`;
      return `• ${label} × ${item.qty}  —  ₹${rupeesStr(item.lineTotalPaise)}`;
    })
    .join('\n');

  if (language === 'ta') {
    return [
      'பானகம் | PAANAGAM CAFÉ',
      'காபியும் கதையும்',
      'Valayapatty, Namakkal',
      '',
      `பில் எண்: ${sale.billNumber}`,
      `தேதி: ${dateStr}`,
      `நேரம்: ${timeStr}`,
      '',
      itemized,
      '',
      `கூட்டுத்தொகை: ₹${rupeesStr(sale.subtotalPaise)}`,
      `தள்ளுபடி: ₹${rupeesStr(sale.discountPaise)}`,
      `வரி (GST): ₹${rupeesStr(sale.taxPaise)}`,
      `மொத்தம்: ₹${rupeesStr(sale.totalPaise)}`,
      '',
      `கட்டண முறை: ${sale.paymentMethod}`,
      `கட்டண நிலை: ${sale.paymentStatus}`,
      '',
      'நன்றி! மீண்டும் வருக ☕',
    ].join('\n');
  }

  if (language === 'en') {
    return [
      'PAANAGAM CAFÉ',
      'Valayapatty, Namakkal',
      '',
      `Bill No: ${sale.billNumber}`,
      `Date: ${dateStr}`,
      `Time: ${timeStr}`,
      '',
      itemized,
      '',
      `Subtotal: ₹${rupeesStr(sale.subtotalPaise)}`,
      `Discount: ₹${rupeesStr(sale.discountPaise)}`,
      `Tax: ₹${rupeesStr(sale.taxPaise)}`,
      `Total: ₹${rupeesStr(sale.totalPaise)}`,
      '',
      `Payment Mode: ${sale.paymentMethod}`,
      `Payment Status: ${sale.paymentStatus}`,
      '',
      'Thank you for visiting Paanagam Café.',
    ].join('\n');
  }

  return [
    'பானகம் | PAANAGAM CAFÉ',
    'காபியும் கதையும்',
    'Valayapatty, Namakkal',
    '',
    `Bill No: ${sale.billNumber}`,
    `Date: ${dateStr}`,
    `Time: ${timeStr}`,
    '',
    itemized,
    '',
    `Subtotal: ₹${rupeesStr(sale.subtotalPaise)}`,
    `Discount: ₹${rupeesStr(sale.discountPaise)}`,
    `Tax: ₹${rupeesStr(sale.taxPaise)}`,
    `Total: ₹${rupeesStr(sale.totalPaise)}`,
    '',
    `Payment Mode: ${sale.paymentMethod}`,
    `Payment Status: ${sale.paymentStatus}`,
    '',
    'நன்றி! மீண்டும் வருக ☕',
    'Thank you for visiting Paanagam Café.',
  ].join('\n');
}

export function buildReceiptPdfDocument(
  sale: Sale,
  logoDataUrl?: string
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: [80, 175] });
  let y = 10;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', 30, y, 20, 20);
      y += 23;
    } catch {
      // Fallback cleanly to text header if logo image cannot decode
    }
  }

  doc.setFontSize(11);
  doc.text('PAANAGAM CAFE', 40, y, { align: 'center' });
  y += 5;
  doc.setFontSize(8);
  doc.text('Kaapiyum Kadhaiyum · Valayapatty, Namakkal', 40, y, { align: 'center' });
  y += 6;
  doc.line(5, y, 75, y);
  y += 5;

  doc.text(`Bill No: ${sale.billNumber}`, 6, y);
  y += 4;
  doc.text(`Date: ${formatISTDate(sale.createdAt)}  ${formatISTTime(sale.createdAt)}`, 6, y);
  y += 4;
  doc.text(`Order: ${sale.orderType}`, 6, y);
  y += 5;
  doc.line(5, y, 75, y);
  y += 5;

  for (const item of sale.items) {
    if (y > 140) { doc.addPage([80, 175]); y = 10; doc.text(`Bill: ${sale.billNumber} (continued)`, 6, y); y += 6; }
    doc.text(`${item.name} x${item.qty}`, 6, y);
    doc.text(`Rs.${rupeesStr(item.lineTotalPaise)}`, 74, y, { align: 'right' });
    y += 4.5;
  }

  y += 2;
  if (y > 115) { doc.addPage([80, 175]); y = 10; }
  doc.line(5, y, 75, y);
  y += 5;
  doc.text('Subtotal:', 6, y);
  doc.text(`Rs.${rupeesStr(sale.subtotalPaise)}`, 74, y, { align: 'right' });
  y += 4;
  doc.text('Discount:', 6, y);
  doc.text(`-Rs.${rupeesStr(sale.discountPaise)}`, 74, y, { align: 'right' });
  y += 4;
  doc.text('GST:', 6, y);
  doc.text(`Rs.${rupeesStr(sale.taxPaise)}`, 74, y, { align: 'right' });
  y += 5;

  doc.setFontSize(10);
  doc.text('TOTAL:', 6, y);
  doc.text(`Rs.${rupeesStr(sale.totalPaise)}`, 74, y, { align: 'right' });
  y += 6;

  doc.setFontSize(8);
  doc.text(`Payment: ${sale.paymentMethod} (${sale.paymentStatus})`, 6, y);
  y += 7;
  doc.text('Thank you for visiting Paanagam Cafe!', 40, y, { align: 'center' });

  return doc;
}
