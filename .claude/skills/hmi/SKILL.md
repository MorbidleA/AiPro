---
name: hmi
description: Vijeo Designer Basic .vdz projeleri üretme/düzenleme: format kuralları, nesne baytları (Switch, Ellipse, Numeric), script, vdzlib araçları, doğrulama ve teslim.
---

# HMI (Vijeo Designer Basic .vdz) skill

Depo: `MorbidleA/FirstAiProject` (private). Ayrıntılı notlar: `docs/vdz-format-notlari.md`, `docs/nesne-ayarlari.md`, `docs/plc-notlari.md`, `docs/katalog-hazirlama.md`. Araçlar: `araclar/vdzlib/` (cfb.py, fix.py, tok.py, gobj.py, nesneler.py, verify.py, make_tp3.py, make_script_deneme.py). Hedef panel: HMIET6500, 1024x600.

## Çalışma akışı
1. İlgili docs dosyasını oku, `ornekler/` altındaki kaynak projeyi KOPYALAYARAK çalış (orijinale dokunma).
2. Değişikliği vdzlib araçlarıyla yap (elle bayt yaması yok). Bilinmeyen nesne/ayar çıkarsa uydurma: kullanıcıdan TEK ayarı değişik küçük bir ikinci proje iste (fark çifti yöntemi).
3. Çıktıyı `testler/` altına yeni, benzersiz proje adıyla yaz; `python araclar/vdzlib/verify.py <kaynak> <cikti>` çalıştır (PLC değişkeni olmayan projede derin kontrol uyarı verir, ilk kontroller geçerli).
4. Commit + push (önce `git fetch origin main`); kullanıcı GitHub'dan indirir. Bu ortamda Vijeo yok: açılıp açılmadığını kullanıcı doğrular. Teslimde "Vijeo'da kontrol edilecekler" listesi ver.
5. Doğrulanan bulguları docs'a ve (varsa) Projects'e `claude/vdz-format-notlari.md` olarak yaz.

## Altın kurallar
- .vdz = ZIP (girdi adları ters bölü) → içinde `<ProjeAdi>.SwxCF` (OLE CFB v3, MFC arşiv akışları). Vijeo'daki proje adı iç dosya adıdır; zip adı değil. Her çıktıda benzersiz ad (Project.SwxCF kalırsa Vijeo hep "Project" der).
- OLE'yi yalnızca `cfb.py` ile oku/yaz (olefile yeni akış ekleyemez).
- Nesne metni değişince uzunluk alanları `fix.rewrite_object` ile yeniden hesaplanır.
- Yeni değişken → NameServer + TagDatabase + xref + StatusFlags birlikte güncellenir (örnek make_tp3.py). Yeni metin → LangManagerData'ya yeni kimlikle (0x14 = sonraki kimlik, 0x87 = sayı).
- Dizgiler: Z (u32 bayt uzunluğu + UTF-16 + NUL), M (MFC CString FF FE FF n). Kayıt ayracı `DA 50 ED 1C`.
- GraphicalObject akışı: `u8 02` + nesneler (`u32 len` + 16B başlık + gövde: GUID16, 03, u32 idx, int16 l,t,r,b, Z ad ...) + `u32 0` + kuyruk. Başlıktaki 4-15. baytlar kimlik/zaman damgasıdır (karşılaştırmada yok say).

## Nesne tipleri (GUID öneki)
Switch d5ce7c34 (BUTON DA BUDUR), NumericDisplay e2a5d55f, Image 733b9cc2, Text ccb0d4cf, Rectangle 914ae63b, Lamp f0d93463, ImageDisplay/MessageDisplay 96999623, Group 3878213e, BarGraph 6cae3112, EventSummary 2f7fc186, Ellipse 0910a422. Kullanıcının en çok kullandıkları: switch, button, lamp, rectangle, ellipse, text, image (SVG, saydam arka plan), numeric display (input dahil), script.

## Doğrulanmış (Vijeo'da denendi)
- Konum: nesnenin 21+20 ofsetinde int16 l,t,r,b (`nesneler.konum_ayarla`).
- Switch script: iki Z metin (editör kodu `{T,2:1.<anahtar>,<Degisken>}` referanslı + derlenmiş `end:{...TagDB.<Degisken>.write(...);\r\n}`), satır sonu CRLF; önlerinde 4 sabit u32 (01,09,01,5a, anlamı bilinmiyor, değiştirme). `nesneler.switch_script`. ScriptDeneme1: +10 çalıştı.
- Ellipse: işaret `DA50ED1C02000000`; +8 Fore (R,G,B,0), +12 Line Color, +16 Back Color 🔶, +26 Line Width (double), +34 Line Style (u16, 0=SOLID 1=DASH), +36 Pattern (u32) 🔶. `nesneler.elips_renk`, `elips_kalinlik`, `elips_cizgi` (çizgi çifti bayt bayt doğrulandı).

## Çözüldü ama üretilmedi / belirsiz
- Switch etiketi (Label Type Disabled→Text): nesnede küçük değişiklik + etiket metin kimliği (0x32), LangManagerData'ya yeni kayıt (Arial), stil adı Switch_0001→Switch_0002 (başka tabloda karşılığı olabilir).
- NumericDisplay Float: Sayac tipi TagDatabase'te 02→06, betikte getIntValue→getFloatValue, bayrak 0x40→0x80, hane 4.2. Aynı anda 5 ayar değişmişti (Float, 4.2, Zero Suppress kapalı, Input Mode açık, Format Fixed) → tek tek bayt eşlemesi için ayrı fark çiftleri gerekir.
- Bilinmeyenler: Switch Mode/Style/Hold Delay/Buzzer, Image SVG aktarımı, görünürlük koşulları, animasyon sekmeleri.

## PLC bağlantısı
HMI external referans sayıları sembol tablosundaki sıradır (gvlStr içinde alfabetik); PLC'ye değişken eklenirse sıra kayar. HMI gömülü sembol tablosu PLC'ye göre eski (29 eksik değişken). İsimlendirme: `gvlStr.<ekipman>.<alan>` (knt=komut, izl=izleme, alr=alarm, dgr=değer). PLC parolası PollyBoot.vdz içinde düz metin: depoya/çıktıya kopyalama, kullanıcıya değiştirmesini öner.

## AiPro deposunda (bu depo) — TypeScript uygulaması
- Kod: `studio/src/hmi/olepatch.ts` (OLE okuma, yerinde yama, `rebuild` = akışlar büyüyebilir; dizin girdileri korunur, YENİ akış/depo eklemez), `studio/src/hmi/vdz.ts` (değişken ekleme, proje adı, nesne ekleme), `studio/src/hmi/vdzobj.ts` (tok/fix/gobj/lang'ın TS karşılığı; Python çıktısıyla bayt bayt aynı test edildi).
- Panel: HMIET6400 (640x480), TM221 ile Modbus TCP. Değişkenler External, `ModbusEquipment01`, adresler %M/%MW/%MD/%MF.
- Doğrulanmış (Vijeo'da açıldı): değişken ekleme (BOOL/INT/DINT/REAL), proje adı. TagDatabase kök çocuk sayısı (FFFFFFFF <adet> 01000000 A50F…) güncellenmezse "Unable to open the project".
- Nesne ekleme yöntemi: şablon .vdz'deki örnek nesne (proto) kopyalanır → ad, idx (gövde +17), konum (gövde +21), değişken metinleri (`{T,2:1.<kayıt no>,<Ad>}`, `TagDB.<Ad>`, `<Ad>\n`), metin numarası (LangManager'a kopya) değiştirilir; WindowObject ofset 98 = en büyük nesne no.
- Stiller `Component 1/NativePartStorage/NativePartStream`'de; boş projede bu depo yok → stilli nesneler (Switch, Lamp, NumericDisplay) için örnek nesne şablonda bulunmalı (yeni depo ekleme henüz yok).
- Dışa (PLC/Modbus) bağlı nesnelerde xref ve StatusFlags boş kalıyor (plcbaglantılı.vdz); iç değişkende dolu (ProjectScript.vdz).
- Bilgi notları: `docs/bilgi/formatlar.md`. Testler: `studio/tests/real-vdz.test.ts`.
