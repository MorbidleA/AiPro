# Dosya formatları

## .smbp (Machine Expert Basic)
Düz XML, kök `ProjectDescriptor`. Studio'nun kullandığı öğeler:
- `HardwareConfiguration/Plc/Cpu/Reference`, `.../Extensions/ModuleExtensionObject/Reference`
- `EthernetConfiguration/IpAddress | SubnetMask | GatewayAddress`
- G/Ç ve bellek nesneleri: `<Address>` + `<Symbol>` + `<Comment>` kardeşleri (semboller buradan okunur/yazılır)
- Program: `SoftwareConfiguration/Pous/ProgramOrganizationUnits` → `Name`, `Rungs/RungEntity` → `LadderElements`, `InstructionLines/InstructionLineEntity/InstructionLine`, `Name`, `MainComment`, `IsLadderSelected`
Dışa aktarımda basamaklar IL olarak yazılır (`IsLadderSelected=false`, `LadderElements` boş); ME Basic merdivene geçişi kendisi yapar.
İçe aktarılan basamağın IL'i değişmediyse orijinal `LadderElements` ve `IsLadderSelected` aynen geri yazılır.

### LD (merdiven) ızgarası — kullanıcının LD örneğinden (tests/fixtures/TM221CE40T_ld_ornek.smbp)
- 15 sütun (0..14). Bobin türleri 14. sütunda: `Coil`, `SetCoil`, `ResetCoil`. İşlem bloğu `Operation` 13. sütunda, 2 hücre, alt öğe `OperationExpression` (`%MW102 := %MW102 + 1`).
- Kontaklar: `NormalContact`, `NegatedContact`, `RisingEdge` (alt öğeler: ElementType, Descriptor, Comment, Symbol, Row, Column, ChosenConnection).
- `Comparison` 2 hücre, alt öğe `ComparisonExpression` (`%MW100 &gt; %MW101`, köşeli parantezsiz); örnekte önünde bir `Line` var (sütun 1).
- Boşluklar `Line` (sadece ElementType, Row, Column, ChosenConnection). Dikey geçiş hücresi `VerticalLine`.
- `ChosenConnection` bayrakları Up, Down, Left, Right sırasıyla. Dikey bağlantı hücrenin sağ kenarında: üstte Down, altta Up. Dalın sağa devamı yoksa Right yazılmaz (OR'un alt kontağı `Up, Left`).
- Zamanlayıcı: `Timer` öğesi (Descriptor %TM0, sütun 2, 2 hücre), IL `BLK %TM0 / LD … / IN / OUT_BLK / LD Q / ST … / END_BLK`; ayarı `SoftwareConfiguration/Timers/TimerTM` (Address, Index, Preset, Base=OneSecond).
- Çıkış dalları (paralel bobinler) ME Basic'te IL'de `MPS / MPP` ile yazılıyor (`LD 1`, `MPS`, `AND`, `S`, `MPP`, `AND`, `R`).
- ME Basic yükselen kenarı %Q üzerinde kabul etmiyor: "The instruction LDR %Q0.0 is invalid".
- Studio: `src/plc/ladder.ts` IL'den bu ızgarayı üretir; kullanıcının 7 basamağı birebir aynı çıkar (tests/ladder.test.ts).

### Gerçek dosyadan öğrenilenler (TM221CE40T + TM3DI16/G + TM3DQ16T/G + TM3AI4/G)
- UTF-8 BOM, CRLF, 2 boşluk girinti, boş öğe `<X />` (.NET XmlSerializer çıktısı) → `writeDotNetXml`.
- `LadderEntity`: `ElementType` (Coil, Line…), `Descriptor`, `Comment`, `Symbol`, `Row`, `Column` (0..14 → bobin 14. sütunda), `ChosenConnection` ("Left, Right").
- `InstructionLine` biçimi: komut + 4 boşluk + operand (`LD    %M1`).
- Bellek kapsayıcıları doğrudan `SoftwareConfiguration` altında, şablonda boş: `MemoryBits/MemoryBit`, `MemoryWords/MemoryWord`, `MemoryDoubleWords/MemoryDoubleWord`, `MemoryFloats/MemoryFloat`, `ConstantWords/ConstantWord`. Öğe: `Address, Index, Symbol, Comment` (sırası önemli).
- `SystemBits` (57 öğe) ve `SystemWords` (158 öğe) de `MemoryBit`/`MemoryWord` öğesi kullanır → sembol eklerken bunlara dokunulmaz, %S/%SW içe aktarmada atlanır.
- `MemoryBitsMemoryAllocation` / `MemoryWordsMemoryAllocation`: `Manual` + `ForcedCount` (512 / 2000). Daha yüksek adres kullanılırsa artırılır.
- G/Ç öğelerinde (ör. `DiscretInput`: Address, Index, DIFiltering, DILatch) sembol yoksa Symbol/Comment hiç yazılmaz; eklenirken Index'ten hemen sonra konur.
- `ModuleExtensionObject/Index` 0 tabanlı; modül referansı `/G` sonekli (TM3DI16/G). Adresleme slot 1'den: %I1.x, %Q2.x, %IW3.x.
- `Cpu/EthernetConfiguration`: IpAddress, SubnetMask, GatewayAddress, IpAllocationMode (FixedAddress).
  - Doğrudan altta `ProgrammingProtocolEnabled`, `EthernetIpAdapterEnabled`, `ModbusServerEnabled`, `AutoDiscoveryProtocolEnabled` = ETH1 sayfasındaki **Security Parameters** kutuları. HMI/SCADA için `ModbusServerEnabled` (ve programlama için `ProgrammingProtocolEnabled`) true olmalı.
  - `ModbusTcpSlave/ModbusServerEnabled` = Modbus TCP sayfasındaki **Modbus mapping Enabled** (%IWM/%QWM I/O scanner eşlemesi). Açılırsa `UnitId` (1..247), `HoldingRegister`/`InputRegister` (1..20) ve `InputRegisters`/`HoldingRegisters` altında `NetworkObject` (%QWM0, %IWM0…) gerekir; yoksa ME Basic yapılandırma hatası verir. HMI'nin %M/%MW okuması için gerekmez, Studio açmaz.

## PLCopen XML (Machine Expert)
`http://www.plcopen.org/xml/tc6_0200`. POU'lar `types/pous/pou`, ST gövdesi `body/ST/xhtml`. GVL 3S uzantısı:
`addData/data[@name="http://www.3s-software.com/plcopenxml/globalvars"]/globalVars`.

## Vijeo Designer Basic (.vdz) — gerçek HMIET6400 projesinden
- `.vdz` = ZIP (ters bölü yolları): `Project.SwxCF` + `DataFilesBackup\T_1\...`.
- `Project.SwxCF` = OLE/CFB bileşik belge (sektör 512, mini 64, eşik 4096). Akışların çoğu ikili MFC serileştirmesi.
- Modbus TCP ekipmanı: `Targets/Target 1/Component 2/Driver1/Equipment1/ProtocolConfig`
  = int32 sürüm (7), int32 bayt uzunluğu, UTF-16 `[4]T:0:<IP>:<port>:<unitId>:0:0.0.0.0:120:1:6:3:1\0`, sonra `03 00 00 00 00 00 00 00`.
- Sürücü adı `DriverList`'te: "Schneider Electric Industries SAS" / "Schneider_Modbus_PDL_TCP".
- Model: `PrimaryTarget/Document` içinde UTF-16 `Target_HMIET6`, `Model_HMIET6400`, IP, bilgisayar adı.
- Değişkenler `Services/TagDatabase` (ikili, özellik-ID kayıtları) + `Services/NameServer` (adlar). Ekranlar `.../WindowList/BasePanelsList/PanelN/GraphicalObject` (ikili).
- Studio sadece ProtocolConfig'i **yerinde** yamalar (`src/hmi/olepatch.ts`): sektör zinciri ve diğer akışlar bayt bayt aynı kalır. `cfb` kütüphanesi yazarken ek akış eklediği için kullanılmıyor.
- Değişken Düzenleyici sütunları: `Name, Data Type, Data Source, Scan Group, Device Address, Alarm Group, Logging Group, Alias Name` → örn. `BOOL01,BOOL,External,ModbusEquipment01,%M0,Disabled,None,`.
- TM221 ile Modbus TCP'de adres doğrudan PLC adresidir (%M0, %MW10, %MD20, %MF30).
- TM241 + Vijeo Designer: Modbus yerine Machine Expert native (SoMachine Network, Symbol Configuration'da yayınlanan `Application.GVL.<ad>`) tercih edilir.

### .vdz değişken kayıtları (Services/TagDatabase) — 4 değişkenli örnekten çıkarıldı
- Akış başı: int32 9, int32 (akış boyu − 9).
- Kullanıcı değişkenleri ardışık kayıtlar: `DA 50 ED 1C` + int32 kayıt no (0x1C, 0x1D…) + int32 sınıf 0x0FA5 + `EF EF EF EF` + int32 (özellik sayısı + 1) + özellikler + 8 sıfır bayt. Liste `DA 50 ED 1C DA 50 ED 1C` ile biter.
- Özellik = int32 kimlik, int32 tür, değer. Türler: 1/3/6/7/0x0E/0x0F/0x10 = int32, 4 = metin (int32 karakter sayısı + UTF-16, sonlandırıcısız), 5 = double, 0x14 = int dizisi (sayı + int32'ler).
- Görülen kimlikler: 0x01/0x02 veri tipi kodu (INT 8, Integer 7, DINT 0x0A, REAL 2; BOOL'da 0x01 yok, 0x02=8), 0x04 (tür 0x10) NameServer'daki ad numarası (0x43…), 0x08 başlangıç değeri, 0x2B cihaz adresi (`%M0`, `%MW0`, `%MW1`, `%MF2`, `%MD10`), 0x2F (0x0E, 0), 0x30 (0x0F, 1) yalnız DINT'te, 0x15–0x25 ve 0x37–0x3A REAL ölçek/limit double'ları (0..100), 0x4F [0x56, 7, 1] (tarama grubu?), 0x64 (tür 6) sıradaki nesne no (0x2F, 0x30…).
- Liste yapısı: önce sistem değişkeni grupları (kayıt no 1…0x1B), gruplar arasında `DA DA`; kullanıcı değişkenleri son gruba eklenir. Listenin sonu: `DA 50 ED 1C DA 50 ED 1C` + int32 **sıradaki kayıt no** + hemen ardından yine `DA DA` (sonraki bölüm, sınıf 0x0FA9).
- `FF FF FF FF <adet> 01 00 00 00 A5 0F 00 00 EF EF EF EF` (ofset ~2421): listedeki TOPLAM KAYIT SAYISI (sistem + kullanıcı). Güncellenmezse Vijeo "Unable to open the project" verir (doğrulandı: W1/W2).
- Akışın 163–957 arası tip sözlüğüdür (karma sırası değişebilir, içerik aynı).
- 0x64 = LangManagerData'daki metin kaydı no'su (değişken açıklaması).

### NameServer
- Ağaç yapısı; değişken kapsamı (sistem `_CurPanelID` vb. dahil): u16 adet + { int32 ad no, int32 bayt uzunluğu (\0 dahil), UTF-16 ad\0 } (karma sırası). Akışın son int32'si sayaç (her zaman "sıradaki" değil → Studio en büyük no + 1 kullanır).

### LangManagerData (Targets/Target 1/Component 1/LangManager)
- Ofset 20: int32 sıradaki metin no. Dil adı ("Language1", ofset 105 bayt uzunluğu) bittikten 6 bayt sonra: int32 toplam metin sayısı; ardından int32 43 (karma tablosu boyu).
- Kayıt: int32 metin no + `02 00 00 00 00 00 00 00 01 04 00 00 00` + 8 sıfır + Arial yazı tipi kaydı + `04 00 00 00` (boş metin = 70 bayt). Sıra: (no mod 43)·12 mod 43, sonra no.

### Studio'nun değişken yazması (`addVariables`, `OleFile.rebuild`) — doğrulandı (test)
- BOOL→%M, INT→%MW, DINT→%MD, REAL→%MF; UINT/WORD INT olarak, UDINT/DWORD DINT olarak yazılır. %I/%Q ve bit adresleri atlanır (CSV).
- Boş şablona INT/REAL/DINT eklendiğinde kayıtlar, Vijeo'nun yazdığıyla kimlikler hariç bayt bayt aynı; metin kayıtları ve sıraları aynı.
- OLE yeniden kurulurken dizin girdileri (ad, CLSID, ağaç, zaman) korunur; sadece başlangıç sektörü/boyut değişir.
- Proje adı hiçbir akışta yok: Vijeo adı ZIP içindeki `<ad>.SwxCF` dosya adından alır (doğrulandı: W3).
- NameServer son int32 = son kullanılan ad no. NameServer kova sırası MFC `HashKey<int>` (16807·no mod 2³¹−1) mod 37.

### Ekran nesneleri (Panel/GraphicalObject) — önceki çalışma (FirstAiProject/vdzlib) + bu depo
- Akış: `u8 02` + nesneler + `u32 0` + kuyruk. Nesne: `u32 len` + 16 B başlık + gövde: GUID(16) `03` u32 idx, int16 sol,üst,sağ,alt (sağ = sol+gen−1), Z ad …
- Tipler (GUID öneki): Switch d5ce7c34 (buton da bu), NumericDisplay e2a5d55f (giriş dahil), Text ccb0d4cf, Rectangle 914ae63b, Lamp f0d93463, Ellipse 0910a422, Image 733b9cc2, Group 3878213e, BarGraph 6cae3112.
- Değişken bağlantısı metinlerde: `{T,2:1.<kayıt no>,<Ad>}`, `(TagDB.<Ad>.getIntValue(0))`, `<Ad>\n`, `TagDB.<Ad>\n`. Metin değişince nesne uzunluğu (ve varsa `5f8f1e52…` alt blokları) yeniden hesaplanır.
- Metin içeriği nesnede değil: u32 metin no → LangManagerData (0x14 sıradaki no, 0x87 sayı; kayıt: no, 2, bayt uzunluğu, metin, u8 biçim + yazı tipi bloğu).
- WindowObject ofset 98: panelin en büyük nesne no'su.
- Şablon HMIET6400_bos.vdz'nin Panel1'inde Text01 ("deneme", metin 0x2e) var.
- Stiller (Switch_0001/Square01, Lamp_0002/Round01, Display_0002/DD00001) `NativePartStorage/NativePartStream`'de.
