# Gerçek yazılımla doğrulanacaklar

Bu maddeler ilgili yazılım elde olmadan yazıldı; gerçek dosyalarla teyit edilince işaretlenecek.

- [ ] Şablonsuz üretilen `.smbp` Machine Expert Basic'te açılıyor mu? (şablonlu yol önerilir)
- [ ] Sadece IL içeren basamaklar (boş `LadderElements`) ME Basic'te merdivene dönüştürülebiliyor mu?
- [x] Bellek sembolleri kapsayıcısı: `MemoryBits/MemoryBit`, `MemoryWords/MemoryWord` (gerçek dosya)
- [ ] `MemoryDoubleWord` / `MemoryFloat` öğe adları (kapsayıcı adlarından çıkarıldı, örnekle teyit)
- [x] Kontak, paralel kol, S/R bobin, karşılaştırma/işlem bloğu, zamanlayıcı `LadderEntity` adları
- [ ] ME Basic sembol listesi CSV içe aktarma sütun düzeni.
- [x] Vijeo Basic Değişken Düzenleyici sütunları (ekran görüntüsünden)
- [ ] Vijeo Basic CSV içe aktarma dosyası birebir aynı mı (gerçek dışa aktarım örneği)
- [x] .vdz ekipman IP/port/Unit ID yerinde yamalama
- [x] .vdz içine değişken yazmak (BOOL/INT/DINT/REAL, Modbus ekipmanı) — Vijeo'da hatasız açıldı (X1, X2, Ornek_HMI_degiskenli)
- [x] .vdz proje adı (<ad>.SwxCF) — doğrulandı
- [ ] .vdz içine ekran nesnesi yazmak (GraphicalObject ikili; nesneli örnek gerekli)
- [ ] TM241 + Vijeo Designer SoMachine Network ekipman/sembol ayrıntıları
- [ ] HMI model çözünürlükleri (katalogla).

## ME Basic "not an EcoStruxure Machine Expert - Basic file, or corrupted" hatası
`ornekler/Ornek_TM221CE40T.smbp` açılmadı. Sebebi ayırmak için `ornekler/teshis/` altındaki dosyaların her biri şablona tek bir değişiklik ekler:
1 IP · 2 Modbus sunucu · 3 G/Ç sembolü · 4 %M sembolü · 5 basit IL basamağı · 6 Türkçe basamak adı · 7 karşılaştırma/işlem bloğu · 8 S/R · 9 POU adı.
- [x] 1. set: 9 dosyanın hepsi tek başına açıldı (2'de Modbus mapping yapılandırma hatası → düzeltildi). Kullanıcı ladder (LD) istiyor.
- [x] 2. set: hiçbiri açılma hatası vermedi → asıl sebep Modbus mapping'in açılmasıydı (düzeltildi). LDR %Q0.0 geçersiz.
- [x] Ortak koşuldan birden çok bobin (dikey dağıtım, sütun 12) ME Basic'te hatasız açıldı
- [ ] `FallingEdge`, `NegatedCoil` adları (şimdilik bu basamaklar IL kalır)
- [x] Zamanlayıcı (TON, 1 s) LD bloğu + Timers/TimerTM üretimi (örnek açıldı: kullanıcı onayı bekleniyor)
- [x] TimerTM Base adları: OneMilliSeconds, TenMilliSeconds, OneHundredMilliSeconds, OneSecond, OneMinute (yanlış ad = dosya açılmaz)
- [x] TOF/TP: Base'den sonra `<Type>TOF</Type>` / `<Type>TP</Type>` kabul ediliyor
- [ ] TimerTM'de Symbol/Comment yeri
- [x] Sayaç (%C) bloğu: kullanıcı örneği birebir üretiliyor
- [ ] Sayaç içeren tam örneğin ME Basic'te açılması
- [ ] Blok çıkışında birden çok pin (LD D ... LD F ...) IL biçimi
