# Dosya formatları

## .smbp (Machine Expert Basic)
Düz XML, kök `ProjectDescriptor`. Studio'nun kullandığı öğeler:
- `HardwareConfiguration/Plc/Cpu/Reference`, `.../Extensions/ModuleExtensionObject/Reference`
- `EthernetConfiguration/IpAddress | SubnetMask | GatewayAddress`
- G/Ç ve bellek nesneleri: `<Address>` + `<Symbol>` + `<Comment>` kardeşleri (semboller buradan okunur/yazılır)
- Program: `SoftwareConfiguration/Pous/ProgramOrganizationUnits` → `Name`, `Rungs/RungEntity` → `LadderElements`, `InstructionLines/InstructionLineEntity/InstructionLine`, `Name`, `MainComment`, `IsLadderSelected`
Dışa aktarımda basamaklar IL olarak yazılır (`IsLadderSelected=false`, `LadderElements` boş); ME Basic merdivene geçişi kendisi yapar.
İçe aktarılan basamağın IL'i değişmediyse orijinal `LadderElements` ve `IsLadderSelected` aynen geri yazılır.

### Gerçek dosyadan öğrenilenler (TM221CE40T + TM3DI16/G + TM3DQ16T/G + TM3AI4/G)
- UTF-8 BOM, CRLF, 2 boşluk girinti, boş öğe `<X />` (.NET XmlSerializer çıktısı) → `writeDotNetXml`.
- `LadderEntity`: `ElementType` (Coil, Line…), `Descriptor`, `Comment`, `Symbol`, `Row`, `Column` (0..14 → bobin 14. sütunda), `ChosenConnection` ("Left, Right").
- `InstructionLine` biçimi: komut + 4 boşluk + operand (`LD    %M1`).
- Bellek kapsayıcıları doğrudan `SoftwareConfiguration` altında, şablonda boş: `MemoryBits/MemoryBit`, `MemoryWords/MemoryWord`, `MemoryDoubleWords/MemoryDoubleWord`, `MemoryFloats/MemoryFloat`, `ConstantWords/ConstantWord`. Öğe: `Address, Index, Symbol, Comment` (sırası önemli).
- `SystemBits` (57 öğe) ve `SystemWords` (158 öğe) de `MemoryBit`/`MemoryWord` öğesi kullanır → sembol eklerken bunlara dokunulmaz, %S/%SW içe aktarmada atlanır.
- `MemoryBitsMemoryAllocation` / `MemoryWordsMemoryAllocation`: `Manual` + `ForcedCount` (512 / 2000). Daha yüksek adres kullanılırsa artırılır.
- G/Ç öğelerinde (ör. `DiscretInput`: Address, Index, DIFiltering, DILatch) sembol yoksa Symbol/Comment hiç yazılmaz; eklenirken Index'ten hemen sonra konur.
- `ModuleExtensionObject/Index` 0 tabanlı; modül referansı `/G` sonekli (TM3DI16/G). Adresleme slot 1'den: %I1.x, %Q2.x, %IW3.x.
- `Cpu/EthernetConfiguration`: IpAddress, SubnetMask, GatewayAddress, IpAllocationMode (FixedAddress), `ModbusTcpSlave/ModbusServerEnabled` ve doğrudan altta ikinci bir `ModbusServerEnabled`.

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
