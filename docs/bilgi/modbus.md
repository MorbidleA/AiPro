# Modbus TCP eşleme (Studio / SCADA hizmeti)

Adresler 0 tabanlıdır (Modbus protokol adresi). HMI/SCADA için `%M` / `%MW` kullanın; `%I` / `%Q` doğrudan okunmaz — programda belleğe kopyalayın.

| PLC | Adres | Modbus |
|---|---|---|
| TM221 | `%Mn` | Coil n (FC1 okuma, FC5 yazma) |
| TM221 | `%MWn` | Holding register n (FC3 / FC6) |
| TM221 | `%MDn`, `%MFn` | HR n, n+1 (FC16 yazma) |
| TM221 | `%MWn:Xb` | HR n, bit b (oku-değiştir-yaz) |
| TM241 | `%MWn` | HR n |
| TM241 | `%MDn` | HR 2n, 2n+1 |
| TM241 | `%MXb.x` | HR ⌊b/2⌋, bit (b mod 2)·8 + x |

32 bit değerlerde Schneider varsayılanı **düşük kelime önce** (`wordOrder: LowFirst`).
Varsayılan Unit ID 255. Hizmet bitişik adresleri en fazla 120 register / 1000 coil'lik bloklarda okur.
