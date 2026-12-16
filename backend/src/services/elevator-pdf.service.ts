import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse: (buffer: Buffer) => Promise<{ text: string; numpages: number }> = require('pdf-parse');

export interface ParsedElevatorDeficiency {
  itemNo: number;
  code: string | null;
  description: string;
  severity: string;
  categoryId: string | null;
  categoryName: string;
}

export interface ParsedElevatorReportResult {
  numPages: number;
  severity: string;
  deficiencies: ParsedElevatorDeficiency[];
  rawTextLength: number;
}

const DEFAULT_CATEGORIES = [
  {
    name: 'Makina Dairesi & Kumanda Panosu',
    codePrefixes: '1.',
    keywords: 'makina, makara, kumanda, pano, sigorta, klemens, tahrik, kasnak, halat, fren, motor, şema, sema',
    color: '#3b82f6',
  },
  {
    name: 'Kuyu Üstü, Kabin Üstü & Raylar',
    codePrefixes: '2.',
    keywords: 'kılavuz ray, kilavuz ray, konsol, kabin üstü, güvenlik alanı, guvenlik alani, kuyu duvarı, kuyu duvari',
    color: '#6366f1',
  },
  {
    name: 'Kuyu Dibi & Aydınlatma',
    codePrefixes: '3.',
    keywords: 'kuyu dibi, aydınlatma, aydinlatma, merdiven, tampon, karşı ağırlık, karsi agirlik, dur/stop, kuyu altı',
    color: '#0ea5e9',
  },
  {
    name: 'Durak Kapıları & Kilitler',
    codePrefixes: '4.',
    keywords: 'durak kapı, durak kapi, kilit, acil durum kilit, eşik, esik',
    color: '#f59e0b',
  },
  {
    name: 'Kabin İçi & Kat Seviyesi',
    codePrefixes: '5.',
    keywords: 'kabin içi, kabin ici, buton, lamine cam, seri numarası, kat seviye, adresleme, kabin duvar',
    color: '#8b5cf6',
  },
  {
    name: 'Hidrolik Sistem',
    codePrefixes: '6.',
    keywords: 'hidrolik, silindir, yağ, valf',
    color: '#14b8a6',
  },
  {
    name: 'Yangın, Deprem & Engelli Erişimi',
    codePrefixes: '7.',
    keywords: 'yangın, yangin, deprem, engelli, afad, ts en 81-73, proje, avan',
    color: '#ef4444',
  },
];

export async function ensureDefaultDeficiencyCategories() {
  const existingCount = await prisma.elevatorDeficiencyCategory.count();
  if (existingCount > 0) return;

  for (const cat of DEFAULT_CATEGORIES) {
    await prisma.elevatorDeficiencyCategory.upsert({
      where: {
        facilityId_name: {
          facilityId: 'all',
          name: cat.name,
        },
      },
      update: {},
      create: {
        facilityId: 'all',
        name: cat.name,
        codePrefixes: cat.codePrefixes,
        keywords: cat.keywords,
        color: cat.color,
        isActive: true,
      },
    });
  }
}

function normalizeTr(text: string): string {
  return text
    .toLowerCase()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function isNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^(EK\s*7|RAPOR ONAY|MUAYENE MÜHEND|TEKNİK YÖNET|ADI\/SOYADI|İMZASI|MZASI|AÇIKLAMALAR|Notlar\s*:|A TİPİ MUAYENE|ADRES|TELEFON NO|FAKS NO|E-POSTA|Doküman Kodu|Powered by TCPDF|Dijital Olarak|İmza Zamanı|Bina ID|Cihaz ID|Asansörün\s+\d+|Rapor No:|Sayfa\s+\d+|Bu belge 5070|Yenisahra Mah\.|ASANSÖR PER)/i.test(t)) {
    return true;
  }
  if (/^\d+\s*\/\s*\d+$/.test(t)) return true; // "2 / 4"
  if (/^\d{2}\s*\/\s*\d{2}\s*\/\s*\d{4}$/.test(t)) return true; // "16 / 01 / 2026"
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(t)) return true; // "12.06.2026"
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(t)) return true; // 32 haneli kimlik
  if (/^R\.[A-Z]+\.\d+/i.test(t)) return true; // R.MAL.26.0445.T1
  if (/^\d{6,}\/\d+$/.test(t)) return true; // 700616238/3
  if (/^[A-ZÇĞİÖŞÜ\s\/]{2,35}$/.test(t) && !/[a-zçğıöşü]/.test(t) && t.split(' ').length <= 4) {
    // Mühendis/Yönetici kısa büyük harf isimleri (örn: RECEP ERATA, CİHAN ÖZDEMİR)
    return true;
  }
  return false;
}

function detectSeverity(text: string, fallbackLabel?: string | null): string {
  const norm = normalizeTr(text);
  if (norm.includes('guvensiz') || (fallbackLabel && normalizeTr(fallbackLabel).includes('kirmizi'))) {
    return 'Güvensiz';
  }
  if (norm.includes('hafif kusurlu') || (fallbackLabel && normalizeTr(fallbackLabel).includes('mavi'))) {
    return 'Hafif Kusurlu';
  }
  if (norm.includes('kusurlu') || (fallbackLabel && normalizeTr(fallbackLabel).includes('sari'))) {
    return 'Kusurlu';
  }
  return 'Hafif Kusurlu';
}

function matchCategory(
  code: string | null,
  description: string,
  categories: Array<{ id: string; name: string; codePrefixes: string | null; keywords: string | null; isActive: boolean }>
): { categoryId: string | null; categoryName: string } {
  const active = categories.filter(c => c.isActive);
  const normDesc = normalizeTr(description);

  // 1. Öncelik: Özel anahtar kelime kategorileri (codePrefixes boş olanlar)
  for (const cat of active) {
    if ((!cat.codePrefixes || !cat.codePrefixes.trim()) && cat.keywords) {
      const kws = cat.keywords.split(',').map(k => normalizeTr(k.trim())).filter(Boolean);
      if (kws.some(kw => normDesc.includes(kw))) {
        return { categoryId: cat.id, categoryName: cat.name };
      }
    }
  }

  // 2. Öncelik: EK-7 Madde Kodu öneki eşleşmesi (örn: "1." -> "1.01.02", "1.2.11")
  if (code) {
    for (const cat of active) {
      if (cat.codePrefixes) {
        const prefixes = cat.codePrefixes.split(',').map(p => p.trim()).filter(Boolean);
        if (prefixes.some(p => code.startsWith(p))) {
          return { categoryId: cat.id, categoryName: cat.name };
        }
      }
    }
  }

  // 3. Öncelik: Genel anahtar kelime eşleşmesi
  for (const cat of active) {
    if (cat.keywords) {
      const kws = cat.keywords.split(',').map(k => normalizeTr(k.trim())).filter(Boolean);
      if (kws.some(kw => normDesc.includes(kw))) {
        return { categoryId: cat.id, categoryName: cat.name };
      }
    }
  }

  return { categoryId: null, categoryName: 'Genel / Diğer' };
}

export async function parseElevatorPdfBuffer(
  buffer: Buffer,
  fallbackLabel?: string | null
): Promise<ParsedElevatorReportResult> {
  await ensureDefaultDeficiencyCategories();
  const categories = await prisma.elevatorDeficiencyCategory.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
  });

  const parsed = await pdfParse(buffer);
  const fullText = parsed.text || '';
  const severity = detectSeverity(fullText, fallbackLabel);

  // "ASANSÖRDE TESPİT EDİLEN UYGUNSUZLUKLAR" başlığından sonraki bölümü odakla (varsa)
  const startMarkerRegex = /ASANS[ÖO]RDE\s+TESP[İI]T\s+ED[İI]LEN\s+UYGUNSUZLUKLAR/i;
  const markerMatch = startMarkerRegex.exec(fullText);
  const targetText = markerMatch ? fullText.slice(markerMatch.index + markerMatch[0].length) : fullText;

  const lines = targetText.split(/\r?\n/);

  // AND format: "1 - 1.01.02 (M) - Makina veya..."
  // MMO format: "1)1.2.11- Makina/makara..."
  // Sadece kod formatı: "1.01.02 - ..." veya "1.2.11 - ..."
  // Kodsuz numaralı format (yalnızca uygunsuzluk bölümü içinde): "1) ..." veya "1 - ..."
  const itemWithCodeRegex = /^\s*(\d{1,3})\s*(?:-|\)|\.)\s*(\d+\.\d+(?:\.\d+)?)\s*(?:\([A-Za-zÇĞİÖŞÜçğıöşü]+\))?\s*[-–:]\s*(.+)$/;
  const codeOnlyRegex = /^\s*(\d+\.\d+(?:\.\d+)?)\s*(?:\([A-Za-zÇĞİÖŞÜçğıöşü]+\))?\s*[-–:]\s*(.+)$/;
  const numberedOnlyRegex = /^\s*(\d{1,3})\s*(?:-|\)|\.)\s+([A-ZÇĞİÖŞÜa-zçğıöşü].{8,})$/;
  const stopSectionRegex = /^\s*(AÇIKLAMALAR|Notlar\s*:|A TİPİ MUAYENE KURULUŞUNA)/i;

  const rawItems: Array<{ itemNo: number; code: string | null; descriptionParts: string[] }> = [];
  let currentItem: { itemNo: number; code: string | null; descriptionParts: string[] } | null = null;
  let autoItemNo = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (stopSectionRegex.test(line)) {
      if (currentItem) {
        rawItems.push(currentItem);
        currentItem = null;
      }
      // Çok sayfalı raporlarda (AND gibi) sonraki sayfada liste devam edebilir; sadece A TİPİ MUAYENE'de tamamen dur
      if (/A TİPİ MUAYENE KURULUŞUNA/i.test(line)) break;
      continue;
    }

    const matchWithCode = itemWithCodeRegex.exec(line);
    if (matchWithCode) {
      if (currentItem) rawItems.push(currentItem);
      const itemNo = parseInt(matchWithCode[1], 10);
      autoItemNo = itemNo + 1;
      currentItem = {
        itemNo,
        code: matchWithCode[2].trim(),
        descriptionParts: [matchWithCode[3].trim()],
      };
      continue;
    }

    const matchCodeOnly = codeOnlyRegex.exec(line);
    if (matchCodeOnly && !isNoiseLine(line)) {
      if (currentItem) rawItems.push(currentItem);
      currentItem = {
        itemNo: autoItemNo++,
        code: matchCodeOnly[1].trim(),
        descriptionParts: [matchCodeOnly[2].trim()],
      };
      continue;
    }

    if (markerMatch) {
      const matchNumbered = numberedOnlyRegex.exec(line);
      if (matchNumbered && !isNoiseLine(line)) {
        if (currentItem) rawItems.push(currentItem);
        const itemNo = parseInt(matchNumbered[1], 10);
        autoItemNo = itemNo + 1;
        currentItem = {
          itemNo,
          code: null,
          descriptionParts: [matchNumbered[2].trim()],
        };
        continue;
      }
    }

    if (currentItem && !isNoiseLine(line)) {
      // Devam eden satır
      currentItem.descriptionParts.push(line);
    }
  }

  if (currentItem) {
    rawItems.push(currentItem);
  }

  // Tekrarlanan madde numaralarını (varsa) temizle, düzenli listeye çevir
  const seen = new Set<string>();
  const deficiencies: ParsedElevatorDeficiency[] = [];

  for (const item of rawItems) {
    const description = item.descriptionParts.join(' ').replace(/\s+/g, ' ').trim();
    if (!description || description.length < 5) continue;

    const dedupeKey = `${item.itemNo}|${item.code || ''}|${description.slice(0, 40)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const matched = matchCategory(item.code, description, categories);
    deficiencies.push({
      itemNo: item.itemNo,
      code: item.code,
      description,
      severity,
      categoryId: matched.categoryId,
      categoryName: matched.categoryName,
    });
  }

  return {
    numPages: parsed.numpages || 1,
    severity,
    deficiencies,
    rawTextLength: fullText.length,
  };
}

export function resolveElevatorReportFilePath(reportUrl?: string | null): string | null {
  if (!reportUrl) return null;
  const cleanRel = reportUrl.replace(/^\/+/, '').replace(/\\/g, '/');
  const candidate = path.join(process.cwd(), cleanRel);
  if (fs.existsSync(candidate)) return candidate;
  const alt = path.join(process.cwd(), 'uploads', 'elevator-reports', path.basename(cleanRel));
  if (fs.existsSync(alt)) return alt;
  return null;
}
