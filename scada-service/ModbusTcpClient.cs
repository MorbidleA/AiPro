using System.Buffers.Binary;
using System.Net.Sockets;

namespace AiPro.Scada;

public sealed class ModbusException(string message) : Exception(message);

/// <summary>Bağımlılıksız Modbus TCP istemcisi (FC1, FC3, FC5, FC6, FC16)</summary>
public sealed class ModbusTcpClient(string host, int port, byte unitId, int timeoutMs) : IAsyncDisposable
{
    private TcpClient? _tcp;
    private NetworkStream? _stream;
    private ushort _tid;
    private readonly SemaphoreSlim _lock = new(1, 1);

    public bool Connected => _tcp?.Connected == true;

    private async Task EnsureConnectedAsync(CancellationToken ct)
    {
        if (Connected && _stream != null) return;
        await CloseAsync();
        var tcp = new TcpClient { NoDelay = true };
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeoutMs);
        try { await tcp.ConnectAsync(host, port, cts.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { tcp.Dispose(); throw new ModbusException($"{host}:{port} bağlantı zaman aşımı"); }
        _tcp = tcp;
        _stream = tcp.GetStream();
    }

    public async Task CloseAsync()
    {
        try { _stream?.Dispose(); _tcp?.Dispose(); } catch { /* yok say */ }
        _stream = null; _tcp = null;
        await Task.CompletedTask;
    }

    private async Task<byte[]> RequestAsync(byte[] pdu, CancellationToken ct)
    {
        await _lock.WaitAsync(ct);
        try
        {
            await EnsureConnectedAsync(ct);
            var tid = ++_tid;
            var frame = new byte[7 + pdu.Length];
            BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(0), tid);
            BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(2), 0);
            BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(4), (ushort)(pdu.Length + 1));
            frame[6] = unitId;
            pdu.CopyTo(frame, 7);
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(timeoutMs);
            try
            {
                await _stream!.WriteAsync(frame, cts.Token);
                while (true)
                {
                    var head = new byte[7];
                    await _stream.ReadExactlyAsync(head, cts.Token);
                    var len = BinaryPrimitives.ReadUInt16BigEndian(head.AsSpan(4));
                    if (len < 2 || len > 260) throw new ModbusException("Geçersiz Modbus yanıt uzunluğu");
                    var body = new byte[len - 1];
                    await _stream.ReadExactlyAsync(body, cts.Token);
                    if (BinaryPrimitives.ReadUInt16BigEndian(head) != tid) continue; // eski yanıt, atla
                    if ((body[0] & 0x80) != 0) throw new ModbusException($"Modbus istisna kodu {body[1]} (FC{body[0] & 0x7F}){ExceptionText(body[1])}");
                    if (body[0] != pdu[0]) throw new ModbusException("Beklenmeyen fonksiyon kodu");
                    return body;
                }
            }
            catch (Exception ex) when (ex is OperationCanceledException or IOException or SocketException or EndOfStreamException)
            {
                await CloseAsync();
                if (ex is OperationCanceledException && ct.IsCancellationRequested) throw;
                throw new ModbusException(ex is OperationCanceledException ? "Yanıt zaman aşımı" : ex.Message);
            }
        }
        finally { _lock.Release(); }
    }

    private static string ExceptionText(byte code) => code switch
    {
        1 => " - desteklenmeyen fonksiyon",
        2 => " - geçersiz adres (PLC'de bu adres aralığı yok)",
        3 => " - geçersiz değer",
        4 => " - cihaz hatası",
        _ => "",
    };

    private static byte[] Pdu(byte fc, int a, int b)
    {
        var p = new byte[5];
        p[0] = fc;
        BinaryPrimitives.WriteUInt16BigEndian(p.AsSpan(1), (ushort)a);
        BinaryPrimitives.WriteUInt16BigEndian(p.AsSpan(3), (ushort)b);
        return p;
    }

    public async Task<ushort[]> ReadHoldingRegistersAsync(int address, int count, CancellationToken ct)
    {
        var r = await RequestAsync(Pdu(3, address, count), ct);
        if (r.Length < 2 + count * 2) throw new ModbusException("Kısa yanıt");
        var res = new ushort[count];
        for (var i = 0; i < count; i++) res[i] = BinaryPrimitives.ReadUInt16BigEndian(r.AsSpan(2 + i * 2));
        return res;
    }

    public async Task<bool[]> ReadCoilsAsync(int address, int count, CancellationToken ct)
    {
        var r = await RequestAsync(Pdu(1, address, count), ct);
        var res = new bool[count];
        for (var i = 0; i < count; i++) res[i] = (r[2 + i / 8] & (1 << (i % 8))) != 0;
        return res;
    }

    public Task WriteCoilAsync(int address, bool value, CancellationToken ct) => RequestAsync(Pdu(5, address, value ? 0xFF00 : 0), ct);

    public Task WriteRegisterAsync(int address, ushort value, CancellationToken ct) => RequestAsync(Pdu(6, address, value), ct);

    public Task WriteRegistersAsync(int address, ushort[] values, CancellationToken ct)
    {
        var p = new byte[6 + values.Length * 2];
        p[0] = 16;
        BinaryPrimitives.WriteUInt16BigEndian(p.AsSpan(1), (ushort)address);
        BinaryPrimitives.WriteUInt16BigEndian(p.AsSpan(3), (ushort)values.Length);
        p[5] = (byte)(values.Length * 2);
        for (var i = 0; i < values.Length; i++) BinaryPrimitives.WriteUInt16BigEndian(p.AsSpan(6 + i * 2), values[i]);
        return RequestAsync(p, ct);
    }

    public async ValueTask DisposeAsync() => await CloseAsync();
}
