# AiPro — PLC · HMI · Web SCADA Studio

Schneider Electric projeleri için tek arayüz:

| Bölüm | Hedef yazılım | Studio'nun ürettiği |
|---|---|---|
| **PLC – TM221** | Machine Expert Basic | `.smbp` proje dosyası (IL basamakları + semboller), sembol CSV, G/Ç listesi |
| **PLC – TM241** | Machine Expert (CODESYS) | PLCopen XML (POU + GVL), `.st` dosyaları, G/Ç listesi |
| **HMI** | Vijeo Designer Basic / Vijeo Designer | Şablon .vdz (ekipman IP'si yamalı), değişken CSV (Modbus adresli), ekran çizimleri (SVG), yerleşim tablosu |
| **Web SCADA** | AiPro.Scada Windows hizmeti | `scada-config.json` (hizmet bunu okuyup sayfayı yayınlar) |

Üst menüden **Proje / PLC / HMI / Web SCADA** arasında geçilir. **Dışa Aktar** ve **Yazdır** pencerelerinde istenen kombinasyon seçilir (Hepsi, PLC + HMI, PLC + Web SCADA, sadece biri…).

```
studio/          React + TypeScript tasarım arayüzü (tarayıcıda çalışır, kurulum gerektirmez)
  src/model/     ortak proje modeli, donanım kataloğu, adresleme / Modbus eşleme
  src/plc/       IL ayrıştırıcı + merdiven çizici, .smbp, PLCopen XML, şablonlar, TM221<->TM241 dönüşüm
  src/shared/    HMI / SCADA nesne çizici (Studio ve SCADA çalışma zamanı ortak)
  src/io/        içe / dışa aktarma, ZIP, yazdırma raporu
  runtime/       Web SCADA tarayıcı uygulaması (scada-service/wwwroot içine derlenir)
scada-service/   .NET 8 Windows hizmeti: Modbus TCP okur/yazar, web sayfasını sunar
docs/bilgi/      TM221 / TM241 / Modbus / dosya formatları bilgi notları
```

## Studio'yu çalıştırma

```bash
cd studio
npm install
npm run dev        # geliştirme: http://localhost:5173
npm run build      # dist/ (herhangi bir web sunucusundan veya dosya olarak açılabilir) + SCADA çalışma zamanı
npm test           # çekirdek mantık testleri
```

Proje tarayıcıda otomatik saklanır. `Ctrl+S` → `.aipro.json` indirir, `Ctrl+Z / Ctrl+Y` geri al / yinele.

### İş akışı
1. **Proje** sekmesinde PLC ailesi (TM221 / TM241) ve HMI ailesi (Basic / Designer) seçilir. Aile değiştirildiğinde donanım eşdeğeri seçilir, adresler ve program dönüştürülür (TM221 IL → TM241 ST otomatik).
2. **PLC > Donanım**: denetleyici, TM3 modülleri (raf görünümü), Ethernet/Modbus ayarları, G/Ç listesinde sembol atama.
3. **PLC > Değişkenler**: ortak tag listesi. HMI / SCADA işaretli değişkenlerin Modbus adresi otomatik hesaplanır; çakışma ve tip uyumsuzluğu kırmızı gösterilir.
4. **PLC > Program**: TM221'de basamak başına IL yazılır, merdiven anında çizilir. TM241'de bildirim + ST gövdesi.
5. **PLC > Hazır Fonksiyonlar**: motor start/stop, TON, flaşör, analog ölçekleme, alarm, çalışma saati, iki pompa dönüşümlü — her iki aile için kod üretir, eksik değişkenleri oluşturur.
6. **HMI / Web SCADA**: paletten sürükle-bırak, çoklu seçim, hizalama, simülasyon modu.

### Machine Expert Basic şablonu (önerilen)
`.smbp` formatı belgelenmemiş bir XML olduğundan en güvenli yol: ME Basic'te denetleyici ve modülleri ayarlanmış **boş bir proje** kaydedin, Studio'da *İçe Aktar → Sadece şablon olarak* ile yükleyin. Dışa aktarım bu dosyanın donanım bölümüne dokunmaz; sadece POU/basamakları ve sembolleri yazar. Şablon yoksa dosya sıfırdan üretilir (deneysel).

### Machine Expert (TM241)
ME'de denetleyiciyi seçerek proje açın → *Proje > PLCopenXML İçe Aktar* → üretilen `*_PLCopen.xml`. Ardından programları MAST görevine ekleyin.

### Vijeo Designer / Basic
HMI sekmesinde *Şablon .vdz yükle* ile Vijeo Designer Basic'te kaydedilmiş boş projenizi verin: model okunur, dışa aktarmada Modbus TCP ekipmanının IP / port / Unit ID'si PLC ayarlarına göre yamalanmış `.vdz` üretilir. Ardından *Değişkenler > İçe Aktar* ile `Degiskenler_VijeoDesigner.csv`. Ekranlar (.vdz içinde ikili) henüz yazılmıyor; birebir ölçekli SVG ve koordinat tablosu olarak verilir.

Örnek dosyalar: `ornekler/` (gerçek TM221CE40T şablonu üzerine üretilmiş .smbp, proje json'u, HMI CSV).

## Web SCADA hizmeti

```bash
cd scada-service
dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -o publish
```

`publish` klasörünü sunucuya kopyalayın, Studio'dan aldığınız `scada-config.json`'u yanına koyun ve yönetici PowerShell'de:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-service.ps1
```

Tarayıcı: `http://sunucu:8080`. Sayfadaki **Düzenle** ile nesneler sürükle-bırak taşınır / boyutlandırılır, **Kaydet** hizmetin yapılandırmasına yazar (`editKey` tanımlıysa şifre ister).

| Uç nokta | Açıklama |
|---|---|
| `GET /api/config` | başlık, sayfalar, tag listesi |
| `GET /api/values` | anlık değerler, bağlantı durumu |
| `POST /api/write` `{ "tag": "X", "value": 1 }` | yazma (sadece RW taglar, tip aralığı kontrol edilir) |
| `PUT /api/pages` | sayfa düzenini kaydet |
| `GET /api/status` | okuma blokları, hata |

`"simulate": true` ile PLC olmadan test edilebilir.
