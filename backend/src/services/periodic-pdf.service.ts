import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse: (buffer: Buffer, options?: any) => Promise<{ text: string; numpages: number }> = require('pdf-parse');

export interface ParsedPeriodicDeficiency {
  itemNo: number;
  rawText: string;
  finding: string;
  riskScore: 'Kritik' | 'Yüksek' | 'Önemli' | 'Olası' | 'Önemsiz';
  actionPlan?: string;
  standardNoteCode?: string;
  assignedTo?: string;
}

export interface ParsedPeriodicPdfResult {
  firmName: string;
  inspectorName: string;
  facilityText: string;
  inspectionDate: string; // YYYY-MM-DD
  nextInspectionDate: string; // YYYY-MM-DD
  startDate: string; // YYYY-MM-DDTHH:mm
  endDate: string; // YYYY-MM-DDTHH:mm
  reportDate: string; // YYYY-MM-DD
  reportNo: string;
  result: 'Uygun' | 'Uygun Değil';
  deficiencies: ParsedPeriodicDeficiency[];
  udItems: string[];
  numPages: number;
}

function normalizeTr(text: string): string {
  return text
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function trDateToIso(trDate?: string | null): string {
  if (!trDate) return '';
  const m = trDate.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function addOneYearIso(isoDate: string): string {
  if (!isoDate) return '';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '';
  dt.setFullYear(dt.getFullYear() + 1);
  return dt.toISOString().split('T')[0];
}

export async function parsePeriodicControlPdfBuffer(
  buffer: Buffer,
  sheetTitle = 'Sulu Söndürme PK & Bakım'
): Promise<ParsedPeriodicPdfResult> {
  const parsed = await pdfParse(buffer);
  const fullText = parsed.text || '';
  const normText = normalizeTr(fullText);

  // 1. Firma adı (Teknik Denetim vb.)
  let firmName = '';
  if (normText.includes('teknik-denetim') || normText.includes('teknik denetim')) {
    firmName = 'Teknik Denetim Periyodik Kontrol ve Ölçüm Hizmetleri Ltd. Şti.';
  }

  // 2. Kontrolü yapan mühendis
  let inspectorName = '';
  const engLines = fullText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < engLines.length; i++) {
    const nLine = normalizeTr(engLines[i]);
    if (nLine.includes('makine muhendisi') && engLines[i].includes('/')) {
      const candidate = engLines[i].split('/')[0].trim();
      if (candidate && candidate.length > 3 && !normalizeTr(candidate).includes('yetkili')) {
        inspectorName = candidate;
        break;
      }
    }
    if (nLine.startsWith('adi, soyadi')) {
      const inline = engLines[i].replace(/^Ad[ıi],\s*Soyad[ıi]\s*/i, '').trim();
      if (inline) {
        inspectorName = inline;
        break;
      }
      if (engLines[i + 1]) {
        inspectorName = engLines[i + 1].trim();
        break;
      }
    }
  }

  // 3. Tesis / Firma Adı
  let facilityText = '';
  const facMatch = fullText.match(/Firma\s+Ad[ıi]\s*:?\s*([^\r\n]+)/i);
  if (facMatch?.[1]) {
    facilityText = facMatch[1].trim();
  }

  // 4. Kontrol Başlangıç / Bitiş Tarihi ve Saati (normalize edilmiş metinde ara)
  let inspectionDate = '';
  let startDate = '';
  let endDate = '';

  const startMatch = normText.match(
    /kontrol\s+baslangic\s+tarihi\s+ve\s+saati[\s\S]{0,400}?(\d{2}\.\d{2}\.\d{4})(?:[\s\S]{0,30}?(\d{2})\s*:\s*(\d{2}))?/
  );
  if (startMatch) {
    inspectionDate = trDateToIso(startMatch[1]);
    if (inspectionDate && startMatch[2] && startMatch[3]) {
      startDate = `${inspectionDate}T${startMatch[2]}:${startMatch[3]}`;
    } else if (inspectionDate) {
      startDate = `${inspectionDate}T08:00`;
    }
  }

  const endMatch = normText.match(
    /kontrol\s+bitis\s+tarihi\s+ve\s+saati[\s\S]{0,400}?(\d{2}\.\d{2}\.\d{4})(?:[\s\S]{0,30}?(\d{2})\s*:\s*(\d{2}))?/
  );
  if (endMatch) {
    const endIso = trDateToIso(endMatch[1]);
    if (endIso && endMatch[2] && endMatch[3]) {
      endDate = `${endIso}T${endMatch[2]}:${endMatch[3]}`;
    } else if (endIso) {
      endDate = `${endIso}T12:00`;
    }
  }

  // Fallback: Sayfa 2'deki "25.06.2026 08 : 00" ve "25.06.2026 12 : 00" desenlerini yakala
  const allDateTimes = Array.from(fullText.matchAll(/(\d{2}\.\d{2}\.\d{4})\s*(\d{2})\s*:\s*(\d{2})/g));
  if (!inspectionDate && allDateTimes.length > 0) {
    inspectionDate = trDateToIso(allDateTimes[0][1]);
    if (inspectionDate) {
      startDate = `${inspectionDate}T${allDateTimes[0][2]}:${allDateTimes[0][3]}`;
    }
  }
  if (!endDate && allDateTimes.length > 1) {
    const endIso = trDateToIso(allDateTimes[1][1]);
    if (endIso) {
      endDate = `${endIso}T${allDateTimes[1][2]}:${allDateTimes[1][3]}`;
    }
  }

  // 5. Rapor Tarihi ve No ("05.07.2026 / 26-1059-001")
  let reportDate = '';
  let reportNo = '';
  const repMatch = normText.match(
    /rapor\s+tarihi\s+ve\s+no[\s\S]{0,400}?(\d{2}\.\d{2}\.\d{4})\s*\/\s*([a-z0-9\-\/]+)/
  );
  if (repMatch) {
    reportDate = trDateToIso(repMatch[1]);
    reportNo = repMatch[2].trim().toUpperCase();
  } else {
    const repPairFallback = fullText.match(/(\d{2}\.\d{2}\.\d{4})\s*\/\s*(\d{2}-\d{3,5}-\d{2,4})/);
    if (repPairFallback) {
      reportDate = trDateToIso(repPairFallback[1]);
      reportNo = repPairFallback[2].trim();
    } else {
      const repNoFallback = fullText.match(/\b(\d{2}-\d{3,5}-\d{2,4})\b/);
      if (repNoFallback) reportNo = repNoFallback[1];
    }
  }

  // 6. Bir Sonraki Kontrol Tarihi
  let nextInspectionDate = '';
  const nextMatch = normText.match(/bir\s+sonraki\s+kontrol\s+tarihi[\s\S]{0,400}?(\d{2}\.\d{2}\.\d{4})/);
  if (nextMatch) {
    nextInspectionDate = trDateToIso(nextMatch[1]);
  } else if (inspectionDate) {
    nextInspectionDate = addOneYearIso(inspectionDate);
  }

  // 7. 6.1 MEVCUT GÖZLEM VE UYGUNSUZLUKLAR maddeleri (normalize edilmiş indeks ile dilimle)
  const deficiencies: ParsedPeriodicDeficiency[] = [];
  const obsHeaderMatch = normText.match(/6\.1\.\s*mevcut\s*g[o0]zlem\s*ve\s*uygunsuzluklar/);
  if (obsHeaderMatch && obsHeaderMatch.index !== undefined) {
    const afterStart = obsHeaderMatch.index + obsHeaderMatch[0].length;
    const normRest = normText.slice(afterStart);
    const endMarkerMatch = normRest.match(/(?:notlar\s*:|6\.2\.\s*giderilen|7\.\s*aciklamalar)/);
    const endOffset = endMarkerMatch && endMarkerMatch.index !== undefined ? endMarkerMatch.index : Math.min(normRest.length, 2500);

    // Orijinal fullText'ten aynı karakter aralığını al (Türkçe karakterleri korumak için)
    // Not: normalizeTr uzunluk değiştirebileceği için orijinal metinde 6.1 başlığını satır bazlı da bulalım
    let rawBlock = '';
    const rawHeaderMatch = fullText.match(/6\.1\.[^\r\n]{0,80}?(?:\r?\n|\s+)([\s\S]*?)(?:Notlar\s*:|6\.2\.|7\.\s*A)/i);
    if (rawHeaderMatch?.[1]) {
      rawBlock = rawHeaderMatch[1];
    } else {
      rawBlock = fullText.slice(afterStart, afterStart + endOffset);
    }

    const cleanedBlock = rawBlock.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanedBlock) {
      const itemRegex = /(?:^|\s)(\d{1,3})\s*\)\s*([\s\S]*?)(?=(?:\s\d{1,3}\s*\)\s)|$)/g;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(cleanedBlock)) !== null) {
        const itemNo = parseInt(m[1], 10);
        const rawText = m[2].trim();
        if (!rawText || rawText.length < 3) continue;

        const repRef = reportNo ? ` (Rapor No: ${reportNo})` : '';
        const finding = `${sheetTitle}${repRef} periyodik kontrolünde tespit edilen uygunsuzluk: ${rawText}`;
        deficiencies.push({
          itemNo,
          rawText,
          finding,
          riskScore: 'Yüksek',
        });
      }

      if (deficiencies.length === 0 && cleanedBlock.length > 5 && !/^[-–]+$/.test(cleanedBlock)) {
        const repRef = reportNo ? ` (Rapor No: ${reportNo})` : '';
        deficiencies.push({
          itemNo: 1,
          rawText: cleanedBlock,
          finding: `${sheetTitle}${repRef} periyodik kontrolünde tespit edilen uygunsuzluk: ${cleanedBlock}`,
          riskScore: 'Yüksek',
        });
      }
    }
  }

  // 8. Sayfa 3'teki UD (Uygun Değil) satırları (referans bilgisi)
  const udItems: string[] = [];
  const lines = fullText.split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    const udMatch = t.match(/^(\d{1,2})\s+(.+?)\s+UD$/);
    if (udMatch) {
      udItems.push(`Madde ${udMatch[1]}: ${udMatch[2].trim()}`);
    }
  }

  // 9. 7.2 SONUÇ: KULLANILMASI UYGUN DEĞİLDİR / UYGUNDUR (normalize edilmiş metinde kesin kontrol)
  let result: 'Uygun' | 'Uygun Değil' = 'Uygun';
  const resultSection = normText.match(/7\.2\.\s*sonuc[\s\S]{0,400}/)?.[0] || normText;
  if (/kullanilmasi\s+uygun\s+degildir|uygun\s+degildir/i.test(resultSection)) {
    result = 'Uygun Değil';
  } else if (/kullanilmasi\s+uygundur/i.test(resultSection)) {
    result = 'Uygun';
  } else if (deficiencies.length > 0) {
    result = 'Uygun Değil';
  }

  return {
    firmName,
    inspectorName,
    facilityText,
    inspectionDate,
    nextInspectionDate,
    startDate,
    endDate,
    reportDate,
    reportNo,
    result,
    deficiencies,
    udItems,
    numPages: parsed.numpages || 1,
  };
}

// ---------------------------------------------------------------------------
// TOPLU (ÇOKLU RAPORLU) PERİYODİK KONTROL PDF AYRIŞTIRMA VE BÖLME
// ---------------------------------------------------------------------------

export interface BulkParsedSubReport {
  id: string;
  reportNo: string;
  reportTitle: string;
  sectionLocation: string;
  equipmentName: string;
  moduleGroup: 'ELEKTRIK' | 'MEKANIK' | 'YANGIN';
  sheetType: string;
  firmName: string;
  inspectorName: string;
  facilityText: string;
  inspectionDate: string;
  nextInspectionDate: string;
  reportDate: string;
  result: 'Uygun' | 'Uygun Değil';
  deficiencies: ParsedPeriodicDeficiency[];
  pageIndices: number[]; // 0-based
  pageRangeLabel: string; // e.g. "1-3"
  subPanelSummary?: {
    totalPanels: number;
    compliantPanels: number;
    nonCompliantPanels: number;
  };
}

export interface BulkParsedPeriodicPdfResult {
  facilityText: string;
  totalPages: number;
  reports: BulkParsedSubReport[];
}

const DEFAULT_ASSIGNED_TO = 'Teknik Hizmetler Müdürlüğü';

const GROUNDING_NOTE_LABELS: Record<string, string> = {
  'Not-2': 'Güvenlik şartı sağlanamadığından uygun değildir (Ağır kusur)',
  'Not-3': 'Topraklama bağlantısı yok kontrol edilmelidir (Ağır kusur)',
  'Not-5': '32 A prizlerde 30 mA RCD zorunluluğu (Ağır kusur)',
  'Not-6': '32 A üzeri devrelerde kaçak akım tahkiki eksik (Ağır kusur)',
  'Not-7': 'RCD selektif/gecikmeli tip değil (Yetersiz)',
  'Not-8': 'Nötr-toprak gerilimi yüksek olduğundan ölçüm yapılamadı (Ağır kusur)',
  'Not-9': 'PEN köprüsü dışında PE-N birleşik (Ağır kusur)',
  'Not-10': 'Prizde Nötr-Toprak birleşikliği / sıfırlama tespit edildi (Ağır kusur)',
  'Not-11': 'Pano gövde-kapak köprüsü yok (Ağır kusur)',
};

function classifyReportType(normText: string, rawText: string): {
  reportTitle: string;
  moduleGroup: 'ELEKTRIK' | 'MEKANIK' | 'YANGIN';
  sheetType: string;
  fixedEquipmentName?: string;
} {
  // Elektrik modülü eşleştirmeleri
  if (/alcak\s*gerilim\s*topraklama|topraklama\s*tesisati\s*periyodik|fr\.104/.test(normText)) {
    return {
      reportTitle: 'Topraklama Tesisatı',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'TOPRAKLAMA_PK',
      fixedEquipmentName: 'Topraklama Tesisatı',
    };
  }
  if (/elektrik\s*ic\s*tesisati|gozle\s*kontrol\s*ve\s*fonksiyon\s*testleri|fr\.167/.test(normText)) {
    return {
      reportTitle: 'Elektrik İç Tesisatı',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'ELEKTRIK_PK',
    };
  }
  if (/transformat[oö]r|1-36\s*kv|fr\.078/.test(normText)) {
    return {
      reportTitle: 'Transformatör (YG)',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'TRAFO',
    };
  }
  if (/aku\s*odalari|akumulator\s*tesisati|fr\.159/.test(normText)) {
    return {
      reportTitle: 'Akü Odası',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'UPS',
    };
  }
  if (/ups\s*kontrol\s*raporu|kesintisiz\s*guc/.test(normText)) {
    return {
      reportTitle: 'UPS',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'UPS',
    };
  }
  if (/acil\s*aydinlatma\s*ve\s*yonlendirme/.test(normText)) {
    return {
      reportTitle: 'Acil Aydınlatma ve Yönlendirme',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'ELEKTRIK_PK',
      fixedEquipmentName: 'Acil Aydınlatma ve Yönlendirme',
    };
  }
  if (/paratoner|yildirimdan\s*korunma/.test(normText)) {
    return {
      reportTitle: 'Paratoner Tesisatı',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'PARATONER_PK',
    };
  }
  if (/jenerator\s*(?:periyodik\s*)?kontrol/.test(normText)) {
    return {
      reportTitle: 'Jeneratör',
      moduleGroup: 'ELEKTRIK',
      sheetType: 'JENERATOR_PK',
    };
  }

  // Yangın modülü eşleştirmeleri (öncelikli kontrol)
  if (/yangin\s*sondurme\s*tupu|seyyar\s*yangin\s*sondurme|yangin\s*tupu/.test(normText)) {
    return {
      reportTitle: 'Yangın Söndürme Tüpü',
      moduleGroup: 'YANGIN',
      sheetType: 'SULU_SONDURME_PK_BAKIM',
      fixedEquipmentName: 'Tüp',
    };
  }
  if (/sulu\s*(?:yangin\s*)?sondurme|sprinkler|yangin\s*pompasi|yangin\s*dolabi/.test(normText)) {
    return {
      reportTitle: 'Sulu Yangın Söndürme Sistemleri',
      moduleGroup: 'YANGIN',
      sheetType: 'SULU_SONDURME_PK_BAKIM',
    };
  }
  if (/gazli\s*(?:yangin\s*)?sondurme/.test(normText)) {
    return {
      reportTitle: 'Gazlı Söndürme Sistemleri',
      moduleGroup: 'YANGIN',
      sheetType: 'GAZLI_SONDURME_PK_BAKIM',
    };
  }
  if (/kacis\s*yolu\s*basinc|basinclandirma\s*sistem/.test(normText)) {
    return {
      reportTitle: 'Kaçış Yolu Basınçlandırma Sistemleri',
      moduleGroup: 'YANGIN',
      sheetType: 'BASINCLANDIRMA_PK_BAKIM',
    };
  }
  if (/yangin\s*algilama|algilama\s*ve\s*ihbar/.test(normText)) {
    return {
      reportTitle: 'Yangın Algılama Sistemleri',
      moduleGroup: 'YANGIN',
      sheetType: 'YANGIN_ALGILAMA_PK_BAKIM',
    };
  }

  // Mekanik ana sekmeler
  if (/sicak\s*su\s*kazani|kalorifer\s*kazani|buhar\s*kazani|kizgin\s*yag\s*kazani/.test(normText)) {
    return {
      reportTitle: 'Sıcak Su Kazanı',
      moduleGroup: 'MEKANIK',
      sheetType: 'KAZANLAR',
    };
  }
  if (/chiller|sogutma\s*grubu/.test(normText)) {
    return {
      reportTitle: 'Chiller',
      moduleGroup: 'MEKANIK',
      sheetType: 'CHILLERLER',
    };
  }
  if (/havalandirma\s*tesisat|klima\s*santral|iklimlendirme/.test(normText)) {
    return {
      reportTitle: 'Havalandırma Tesisatı',
      moduleGroup: 'MEKANIK',
      sheetType: 'KLIMA_SANTRALLERI',
    };
  }

  // Diğer Mekanik Ekipmanlar
  if (/genlesme\s*tanki/.test(normText)) {
    return { reportTitle: 'Genleşme Tankı', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/hidrofor/.test(normText)) {
    return { reportTitle: 'Hidrofor', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/boyler\s*tanki|\bboyler\b/.test(normText)) {
    return { reportTitle: 'Boyler Tankı', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/hava\s*tanki|kompresor/.test(normText)) {
    return { reportTitle: 'Hava Tankı', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/yuruyen\s*merdiven|yuruyen\s*bant/.test(normText)) {
    return { reportTitle: 'Yürüyen Merdiven/Bant', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/transpalet|istif\s*makinesi|forklift/.test(normText)) {
    return { reportTitle: 'Transpalet', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/endustriyel\s*kapi|otomatik\s*kapi|kepenk/.test(normText)) {
    return { reportTitle: 'Endüstriyel Kapı', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/atik\s*su\s*tesisat|atiksu|pis\s*su/.test(normText)) {
    return { reportTitle: 'Atık Su Tesisatı', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }
  if (/raf\s*kontrol\s*raporu|depo\s*raf|fr\.003/.test(normText)) {
    return { reportTitle: 'Raf', moduleGroup: 'MEKANIK', sheetType: 'DIGER_MEKANIK_EKIPMANLAR' };
  }

  // Genel fallback: "... KONTROL RAPORU" veya "... MUAYENE RAPORU"
  const titleMatch = rawText.match(/([^\n]{3,60}?)\s+(?:PERİYODİK\s+)?(?:KONTROL|MUAYENE)\s+RAPORU/i);
  const detectedTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : 'Diğer Ekipman';
  return {
    reportTitle: detectedTitle,
    moduleGroup: 'MEKANIK',
    sheetType: 'DIGER_MEKANIK_EKIPMANLAR',
  };
}

function extractPageReportNo(pageText: string): string {
  const m0 = pageText.match(/Rapor\s*Numarası\s*[:\s]*(\d{2}-\d{3,5}-\d{1,4})/i);
  if (m0?.[1]) return m0[1].trim();
  const m1 = pageText.match(/Rapor\s*Tarihi\s*(?:\/|ve)?\s*Rapor\s*No\s*[:\s]*(?:\d{2}\.\d{2}\.\d{4}\s*[-–/]\s*)?(\d{2}-\d{3,5}-\d{1,4})/i);
  if (m1?.[1]) return m1[1].trim();
  const m2 = pageText.match(/Rapor\s*No\s*[:\s]*(\d{2}-\d{3,5}-\d{1,4})/i);
  if (m2?.[1]) return m2[1].trim();
  const m3 = pageText.match(/\b(\d{2}-\d{3,5}-\d{2,4})\b/);
  return m3?.[1]?.trim() || '';
}

function isCoverPage(normPageText: string): boolean {
  return (
    /raporu\s*talep\s*eden\s*firma/.test(normPageText) ||
    /raporun\s*kapsadigi\s*tesisat/.test(normPageText) ||
    /icindekiler/.test(normPageText)
  );
}

function extractBulkDeficiencies(groupText: string): ParsedPeriodicDeficiency[] {
  const deficiencies: ParsedPeriodicDeficiency[] = [];
  const startMatch = groupText.match(
    /(?:6\.1\.?\s*MEVCUT\s*GÖZLEM\s*VE\s*UYGUNSUZLUKLAR|5\.?\s*GÖZLEM\s*VE\s*UYGUNSUZLUKLAR|KONTROLDE\s*TESPİT\s*EDİLEN\s*UYGUNSUZLUKLAR|6\.?\s*KUSUR\s*AÇIKLAMALARI|KUSUR\s*AÇIKLAMALARI|UYGUNSUZLUKLAR)\s*[:\n]/i
  );
  if (!startMatch || startMatch.index === undefined) return deficiencies;

  const afterStart = groupText.slice(startMatch.index + startMatch[0].length);
  const endMatch = afterStart.match(
    /(?:^|\n)\s*(?:6\.2\.|7\.\s*NOTLAR|8\.\s*SONUÇ|SONUÇ\s*[:\n]|DEĞERLENDİRME\s*VE\s*SONUÇ|NOTLAR\s*[:\n]|Nokta\s*sayısı\s*fazla|EK-1|ONAY\s*[:\n]|Kontrolü\s*Yapan)/i
  );
  const block = endMatch && endMatch.index !== undefined ? afterStart.slice(0, endMatch.index) : afterStart.slice(0, 3500);

  const rawLines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const mergedItems: { num: number; text: string }[] = [];

  for (const line of rawLines) {
    // Sayfa altbilgisi / başlık artıkları atla
    if (/^(Doküman\s*No|Sayfa\s*:|Rapor\s*No|Yayın\s*Tarihi|[-–—]+$)/i.test(line)) continue;
    const itemStart = line.match(/^(\d{1,2})\s*[).\-]\s+(.+)$/);
    if (itemStart) {
      mergedItems.push({ num: Number(itemStart[1]), text: itemStart[2].trim() });
    } else if (/^[-•]\s+(.+)$/.test(line)) {
      mergedItems.push({ num: mergedItems.length + 1, text: line.replace(/^[-•]\s+/, '').trim() });
    } else if (mergedItems.length > 0) {
      mergedItems[mergedItems.length - 1].text += ' ' + line;
    } else if (line.length >= 6) {
      mergedItems.push({ num: mergedItems.length + 1, text: line });
    }
  }

  for (const item of mergedItems) {
    const cleaned = item.text.replace(/\s+/g, ' ').trim();
    const norm = normalizeTr(cleaned);
    if (
      cleaned.length < 4 ||
      /^(?:sonuc|degerlendirme)\s*[:\s]/i.test(norm) ||
      /kullanilmasi\s+uygundur|kullanilmasinda\s+sakinca\s+yoktur/i.test(norm) ||
      /tespit\s*edilmemistir|uygunsuzluk\s*yoktur|bulunmamaktadir|kusur\s*yoktur|^yoktur\.?$|^yok\.?$/i.test(norm)
    ) {
      continue;
    }
    deficiencies.push({
      itemNo: item.num,
      rawText: cleaned,
      finding: cleaned,
      riskScore: 'Yüksek',
      assignedTo: DEFAULT_ASSIGNED_TO,
    });
  }

  return deficiencies;
}

function cleanGroundingRowLocation(rowText: string): string {
  // Başındaki sıra numarasını temizle
  let s = rowText.replace(/^\d{1,4}\s+/, '').trim();
  // Ölçüm değerleri / sigorta akımı kolonlarından sonrasını kes
  const cutMatch = s.match(/\s+(?:\d{1,4}\s+(?:C|B|D|TMŞ|NH|K|S)\b|\-\s+\-\s+\-|\d+[.,]\d+\s+\d+[.,]\d+|NOT\s*-?\s*\d{1,2}|UYGUN(?:\s+DEĞİL)?)/i);
  if (cutMatch && cutMatch.index !== undefined && cutMatch.index > 1) {
    s = s.slice(0, cutMatch.index);
  }
  return s.replace(/\s+/g, ' ').trim();
}

function extractGroundingDeficiencies(groupText: string): ParsedPeriodicDeficiency[] {
  const groupedByNote: Record<string, string[]> = {};
  const lines = groupText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 5.1 tablo satırlarını birleştir (çok satırlı ölçüm noktaları için)
  const rows: string[] = [];
  let currentRow = '';
  for (const line of lines) {
    if (/^(Doküman\s*No|Oruç\s*Reis|http:\/\/|ALÇAK\s*GERİLİM|TOPRAKLAMA\s*TESİSATI|5\.1\.|No\s+Ölçüm|In\s*\()/i.test(line)) {
      continue;
    }
    if (/^5\.2\./i.test(line) || /^6\.\s*KUSUR/i.test(line)) {
      if (currentRow) rows.push(currentRow);
      currentRow = '';
      break;
    }
    if (/^\d{1,4}\s+\S+/.test(line)) {
      if (currentRow) rows.push(currentRow);
      currentRow = line;
    } else if (currentRow) {
      currentRow += ' ' + line;
    }
  }
  if (currentRow) rows.push(currentRow);

  for (const row of rows) {
    const noteMatch = row.match(/\bNOT\s*-?\s*(\d{1,2})\b/i);
    if (noteMatch) {
      const n = Number(noteMatch[1]);
      if (n !== 1 && n !== 4 && n >= 2 && n <= 11) {
        const code = `Not-${n}`;
        const loc = cleanGroundingRowLocation(row);
        if (loc) {
          if (!groupedByNote[code]) groupedByNote[code] = [];
          if (!groupedByNote[code].includes(loc)) {
            groupedByNote[code].push(loc);
          }
        }
      }
    } else if (/\bUYGUN\s*DEĞİL\b/i.test(row)) {
      const code = 'Not-2';
      const loc = cleanGroundingRowLocation(row);
      if (loc) {
        if (!groupedByNote[code]) groupedByNote[code] = [];
        if (!groupedByNote[code].includes(loc)) {
          groupedByNote[code].push(loc);
        }
      }
    }
  }

  const results: ParsedPeriodicDeficiency[] = [];
  let idx = 1;
  for (const [noteCode, locations] of Object.entries(groupedByNote)) {
    const label = GROUNDING_NOTE_LABELS[noteCode] || `${noteCode} uygunsuzluğu`;
    results.push({
      itemNo: idx++,
      rawText: `${noteCode}: ${locations.join(', ')}`,
      finding: `[${noteCode}] ${label} (${locations.length} nokta)`,
      actionPlan: `Tespit Edilen Konumlar (${locations.length} nokta):\n${locations.map((l) => `• ${l}`).join('\n')}`,
      standardNoteCode: noteCode,
      riskScore: 'Yüksek',
      assignedTo: DEFAULT_ASSIGNED_TO,
    });
  }

  // 6. KUSUR AÇIKLAMALARI altındaki serbest metin kusurlar varsa onları da ekle
  const freeTextDefs = extractBulkDeficiencies(groupText);
  for (const d of freeTextDefs) {
    results.push({
      ...d,
      itemNo: idx++,
      actionPlan: d.actionPlan || 'İlgili topraklama noktasındaki kusur giderilecektir.',
    });
  }

  return results;
}

function extractPanelNameFromFr167(groupText: string): string {
  const m =
    groupText.match(/Pano\s*Adı\s*(?:\/\s*Etiketi\s*veya\s*kodu)?\s*[:\s]*([^\n]+)/i) ||
    groupText.match(/Ölçüm\s*Noktası\s*\/\s*Etiketi\s*[:\s]*([^\n]+)/i) ||
    groupText.match(/Bölümü\s*[:\s]*([^\n]+)/i);
  return m?.[1]
    ? m[1].replace(/\s+(?:Rapor|Kontrol|Tarihi|Tesis|Doküman|Sayfa).*$/i, '').replace(/\s+/g, ' ').trim()
    : '';
}

function formatPageRangeLabel(indices: number[]): string {
  if (indices.length === 0) return '';
  const sorted = [...indices].sort((a, b) => a - b);
  const first = sorted[0] + 1;
  const last = sorted[sorted.length - 1] + 1;
  return first === last ? `${first}` : `${first}-${last}`;
}

export async function parseBulkPeriodicPdfBuffer(buffer: Buffer): Promise<BulkParsedPeriodicPdfResult> {
  const pagesText: string[] = [];

  const parsed = await pdfParse(buffer, {
    pagerender: async (pageData: any) => {
      const textContent = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      let lastY: number | undefined;
      let text = '';
      for (const item of textContent.items) {
        if (lastY === item.transform[5] || lastY === undefined) {
          text += item.str;
        } else {
          text += '\n' + item.str;
        }
        lastY = item.transform[5];
      }
      pagesText.push(text);
      return text;
    },
  });

  const totalPages = pagesText.length || parsed.numpages || 1;

  // 1. Sayfaları Rapor No'ya göre grupla (kapak sayfalarını bir sonraki rapora bağla)
  const groups: { reportNo: string; pageIndices: number[] }[] = [];
  let pendingOrphanPages: number[] = [];

  for (let idx = 0; idx < pagesText.length; idx++) {
    const pText = pagesText[idx] || '';
    const normP = normalizeTr(pText);
    const pReportNo = extractPageReportNo(pText);

    if (pReportNo) {
      if (groups.length > 0 && groups[groups.length - 1].reportNo === pReportNo) {
        groups[groups.length - 1].pageIndices.push(idx);
      } else {
        groups.push({
          reportNo: pReportNo,
          pageIndices: [...pendingOrphanPages, idx],
        });
        pendingOrphanPages = [];
      }
    } else if (isCoverPage(normP)) {
      pendingOrphanPages.push(idx);
    } else if (groups.length > 0) {
      groups[groups.length - 1].pageIndices.push(idx);
    } else {
      pendingOrphanPages.push(idx);
    }
  }

  if (pendingOrphanPages.length > 0) {
    if (groups.length > 0) {
      groups[groups.length - 1].pageIndices.push(...pendingOrphanPages);
    } else {
      groups.push({ reportNo: '', pageIndices: pendingOrphanPages });
    }
  }

  let globalFacilityText = '';
  const reports: BulkParsedSubReport[] = [];
  const fr167Panels: Array<{
    reportNo: string;
    panelName: string;
    firmName: string;
    inspectorName: string;
    facilityText: string;
    inspectionDate: string;
    nextInspectionDate: string;
    reportDate: string;
    result: 'Uygun' | 'Uygun Değil';
    deficiencies: ParsedPeriodicDeficiency[];
    pageIndices: number[];
  }> = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const grp = groups[gIdx];
    const groupText = grp.pageIndices.map((i) => pagesText[i] || '').join('\n');
    const normGroup = normalizeTr(groupText);

    const { reportTitle, moduleGroup, sheetType, fixedEquipmentName } = classifyReportType(normGroup, groupText);

    // Tesis adı
    const facMatch =
      groupText.match(/(?:Tesis\s*Adı|Firma\s*Adı|İşyeri\s*Adı)\s*[:\s]*([^\n]+)/i) ||
      groupText.match(/RAPORU\s*TALEP\s*EDEN\s*FİRMA\s*BİLGİLERİ[\s\S]{0,150}?Ünvanı\s*[:\s]*([^\n]+)/i);
    let facilityText = facMatch?.[1]?.replace(/\s+(Rapor|Kontrol|Tarihi|Bölümü|Adres).*$/i, '').trim() || '';
    if (!globalFacilityText && facilityText) globalFacilityText = facilityText;
    if (!facilityText) facilityText = globalFacilityText;

    // Bölümü / Konum / Pano Adı
    const secMatch =
      groupText.match(/Bölümü\s*[:\s]*([^\n]+)/i) ||
      groupText.match(/Ekipman\s*(?:Adı|Yeri|Konumu)\s*[:\s]*([^\n]+)/i);
    const sectionLocation = secMatch?.[1]
      ? secMatch[1]
          .replace(/\s+(?:Rapor\s*Tarihi|Kontrol\s*Tarihi|Tesis\s*Adı|Doküman\s*No|Sayfa\s*:).*$/i, '')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

    const equipmentName = fixedEquipmentName
      ? fixedEquipmentName
      : sectionLocation
      ? `${reportTitle} - ${sectionLocation}`
      : reportTitle;

    // Tarihler
    const inspMatch =
      groupText.match(/Periyodik\s*Kontrol\s*Başlangıç\s*Tarihi(?:\s*ve\s*Saati)?\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i) ||
      groupText.match(/Kontrol\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i) ||
      groupText.match(/Muayene\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i);
    const repDateMatch =
      groupText.match(/Rapor\s*Tarihi\s*(?:\/|ve)?\s*(?:Rapor\s*)?No\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i) ||
      groupText.match(/Rapor\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i);
    const nextMatch =
      groupText.match(/(?:Bir\s*)?Sonraki\s*(?:Periyodik\s*)?(?:Kontrol|Muayene)\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i) ||
      groupText.match(/Geçerlilik\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4})/i);

    let inspectionDate = inspMatch?.[1] ? trDateToIso(inspMatch[1]) : '';
    let reportDate = repDateMatch?.[1] ? trDateToIso(repDateMatch[1]) : '';
    if (!inspectionDate && reportDate) inspectionDate = reportDate;
    if (!reportDate && inspectionDate) reportDate = inspectionDate;
    const nextInspectionDate = nextMatch?.[1]
      ? trDateToIso(nextMatch[1])
      : inspectionDate
      ? addOneYearIso(inspectionDate)
      : '';

    // Firma ve Kontrolör
    const firmMatch = groupText.match(/(TEKNİK\s*DENETİM[^\n]*)/i);
    const firmName = firmMatch?.[1]?.replace(/\s+/g, ' ').trim() || 'Teknik Denetim';
    const inspectorMatch =
      groupText.match(/Kontrolü\s*Yapan\s*[:\s]*([^\n]+)/i) ||
      groupText.match(/Adı,?\s*Soyadı\s*[:\s]*([A-ZÇĞİÖŞÜa-zçğıöşü\s]{3,40})/i);
    const inspectorName = inspectorMatch?.[1]?.replace(/\s+(Onay|Tarih|İmza|Mesleği).*$/i, '').trim() || '';

    // Uygunsuzluklar
    const deficiencies =
      sheetType === 'TOPRAKLAMA_PK'
        ? extractGroundingDeficiencies(groupText)
        : extractBulkDeficiencies(groupText);

    // Sonuç (bağımsız değerlendirme)
    let result: 'Uygun' | 'Uygun Değil' = 'Uygun';
    const resultBlockMatch = normGroup.match(/(?:7\.2\.?\s*sonuc|8\.?\s*sonuc\s*ve\s*kanaat|degerlendirme\s*ve\s*sonuc|sonuc)\s*[:\n]?([\s\S]{0,500})/);
    const resultSection = resultBlockMatch?.[1] || '';
    if (/kullanilmasi\s+uygun\s+degildir|uygun\s+degildir|sakincalidir/.test(resultSection)) {
      result = 'Uygun Değil';
    } else if (/kullanilmasi\s+uygundur|kullanilmasinda\s+sakinca\s+yoktur|1\s*yil\s*sureyle[;\s\n]*uygundur/.test(resultSection)) {
      result = 'Uygun';
    } else if (/kullanilmasi\s+uygun\s+degildir/.test(normGroup)) {
      result = 'Uygun Değil';
    } else if (deficiencies.length > 0 && !/kullanilmasi\s+uygundur|kullanilmasinda\s+sakinca\s+yoktur|1\s*yil\s*sureyle[;\s\n]*uygundur/.test(normGroup)) {
      result = 'Uygun Değil';
    }

    // FR.167 Elektrik İç Tesisatı panolarını konsolide etmek üzere topla
    if (reportTitle === 'Elektrik İç Tesisatı') {
      const panelName = extractPanelNameFromFr167(groupText) || sectionLocation || `Pano ${fr167Panels.length + 1}`;
      const panelDefs = deficiencies.map((d, dIdx) => ({
        ...d,
        itemNo: dIdx + 1,
        finding: `[${panelName}${grp.reportNo ? ` - ${grp.reportNo}` : ''}] ${d.finding}`,
        actionPlan: `Konum / Pano: ${panelName}${grp.reportNo ? ` (Rapor No: ${grp.reportNo})` : ''}\n${d.finding}`,
        riskScore: 'Yüksek' as const,
        assignedTo: DEFAULT_ASSIGNED_TO,
      }));
      fr167Panels.push({
        reportNo: grp.reportNo || '',
        panelName,
        firmName,
        inspectorName,
        facilityText,
        inspectionDate,
        nextInspectionDate,
        reportDate,
        result,
        deficiencies: panelDefs,
        pageIndices: grp.pageIndices,
      });
      continue;
    }

    reports.push({
      id: `bulk-rep-${gIdx + 1}`,
      reportNo: grp.reportNo || `Rapor-${gIdx + 1}`,
      reportTitle,
      sectionLocation,
      equipmentName,
      moduleGroup,
      sheetType,
      firmName,
      inspectorName,
      facilityText,
      inspectionDate,
      nextInspectionDate,
      reportDate,
      result,
      deficiencies,
      pageIndices: grp.pageIndices,
      pageRangeLabel: formatPageRangeLabel(grp.pageIndices),
    });
  }

  // Konsolide FR.167 Elektrik İç Tesisatı (Elektrik PK) raporu oluştur
  if (fr167Panels.length > 0) {
    const firstPanel = fr167Panels[0];
    const lastPanel = fr167Panels[fr167Panels.length - 1];
    const allPages = fr167Panels.flatMap((p) => p.pageIndices).sort((a, b) => a - b);
    const nonCompliantPanels = fr167Panels.filter(
      (p) => p.result === 'Uygun Değil' || p.deficiencies.length > 0
    );
    const allPanelDefs = fr167Panels.flatMap((p) => p.deficiencies).map((d, idx) => ({
      ...d,
      itemNo: idx + 1,
    }));

    const consolidatedReportNo =
      fr167Panels.length === 1
        ? firstPanel.reportNo
        : firstPanel.reportNo && lastPanel.reportNo
        ? `${firstPanel.reportNo}..${lastPanel.reportNo}`
        : firstPanel.reportNo || 'Elektrik İç Tesisatı';

    reports.push({
      id: `bulk-rep-fr167-consolidated`,
      reportNo: consolidatedReportNo,
      reportTitle: 'Elektrik İç Tesisatı',
      sectionLocation: `${fr167Panels.length} Pano`,
      equipmentName: `Elektrik İç Tesisatı (${fr167Panels.length} Pano)`,
      moduleGroup: 'ELEKTRIK',
      sheetType: 'ELEKTRIK_PK',
      firmName: firstPanel.firmName,
      inspectorName: firstPanel.inspectorName,
      facilityText: firstPanel.facilityText || globalFacilityText,
      inspectionDate: firstPanel.inspectionDate,
      nextInspectionDate: firstPanel.nextInspectionDate,
      reportDate: firstPanel.reportDate,
      result: nonCompliantPanels.length > 0 ? 'Uygun Değil' : 'Uygun',
      deficiencies: allPanelDefs,
      pageIndices: allPages,
      pageRangeLabel: formatPageRangeLabel(allPages),
      subPanelSummary: {
        totalPanels: fr167Panels.length,
        compliantPanels: fr167Panels.length - nonCompliantPanels.length,
        nonCompliantPanels: nonCompliantPanels.length,
      },
    });
  }

  return {
    facilityText: globalFacilityText,
    totalPages,
    reports,
  };
}

export async function splitPdfPagesToFile(
  srcPdfDoc: PDFDocument,
  pageIndices: number[],
  destDir: string,
  fileName: string
): Promise<{ filePath: string; size: number }> {
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  const validIndices = pageIndices.filter((i) => i >= 0 && i < srcPdfDoc.getPageCount());
  const newPdf = await PDFDocument.create();
  if (validIndices.length > 0) {
    const copiedPages = await newPdf.copyPages(srcPdfDoc, validIndices);
    for (const p of copiedPages) {
      newPdf.addPage(p);
    }
  }
  const bytes = await newPdf.save();
  const filePath = path.join(destDir, fileName);
  fs.writeFileSync(filePath, bytes);
  return { filePath, size: bytes.byteLength };
}
