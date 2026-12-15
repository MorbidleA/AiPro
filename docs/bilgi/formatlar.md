# Dosya formatları

## .smbp (Machine Expert Basic)
Düz XML, kök `ProjectDescriptor`. Studio'nun kullandığı öğeler:
- `HardwareConfiguration/Plc/Cpu/Reference`, `.../Extensions/ModuleExtensionObject/Reference`
- `EthernetConfiguration/IpAddress | SubnetMask | GatewayAddress`
- G/Ç ve bellek nesneleri: `<Address>` + `<Symbol>` + `<Comment>` kardeşleri (semboller buradan okunur/yazılır)
- Program: `SoftwareConfiguration/Pous/ProgramOrganizationUnits` → `Name`, `Rungs/RungEntity` → `LadderElements`, `InstructionLines/InstructionLineEntity/InstructionLine`, `Name`, `MainComment`, `IsLadderSelected`
Dışa aktarımda basamaklar IL olarak yazılır (`IsLadderSelected=false`, `LadderElements` boş); ME Basic merdivene geçişi kendisi yapar.

## PLCopen XML (Machine Expert)
`http://www.plcopen.org/xml/tc6_0200`. POU'lar `types/pous/pou`, ST gövdesi `body/ST/xhtml`. GVL 3S uzantısı:
`addData/data[@name="http://www.3s-software.com/plcopenxml/globalvars"]/globalVars`.

## Vijeo Designer
Proje dosyası kapalı (.vdz zip içinde ikili/özel XML). Değişkenler CSV ile içe aktarılabilir.
