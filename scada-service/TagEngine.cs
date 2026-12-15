using System.Collections.Concurrent;

namespace AiPro.Scada;

/// <summary>Tagleri bloklar halinde periyodik okur, değerleri bellekte tutar, yazma isteklerini işler</summary>
public sealed class TagEngine(ScadaConfig cfg, ILogger<TagEngine> log) : BackgroundService
{
    private sealed record Block(string Device, string Area, int Start, int Count, List<TagConfig> Tags);

    private readonly ConcurrentDictionary<string, object?> _values = new();
    private readonly Dictionary<string, ModbusTcpClient> _clients = new();
    private readonly Dictionary<string, DeviceConfig> _devices = cfg.Devices.ToDictionary(d => d.Id);
    private readonly Dictionary<string, TagConfig> _tags = cfg.Tags.GroupBy(t => t.Name).ToDictionary(g => g.Key, g => g.First());
    private readonly List<Block> _blocks = BuildBlocks(cfg.Tags);
    private readonly Random _rnd = new();
    private volatile bool _connected;
    private volatile string? _error;
    private DateTime _time = DateTime.UtcNow;

    public object Snapshot() => new
    {
        connected = _connected || cfg.Simulate,
        simulate = cfg.Simulate,
        time = _time,
        error = _error,
        values = _values,
    };

    public object Status() => new
    {
        cfg.Title, cfg.Simulate, connected = _connected, error = _error, time = _time,
        devices = cfg.Devices.Select(d => new { d.Id, d.Host, d.Port, d.UnitId }),
        tagCount = cfg.Tags.Count,
        blocks = _blocks.Select(b => new { b.Device, b.Area, b.Start, b.Count, tags = b.Tags.Count }),
    };

    /// <summary>Ardışık adresleri birleştirerek okuma bloklarını oluşturur</summary>
    private static List<Block> BuildBlocks(List<TagConfig> tags)
    {
        var res = new List<Block>();
        foreach (var g in tags.GroupBy(t => (t.Device, t.Area)))
        {
            var max = g.Key.Area == "coil" ? 1000 : 120;
            var gap = g.Key.Area == "coil" ? 32 : 8;
            Block? cur = null;
            foreach (var t in g.OrderBy(t => t.Address))
            {
                var end = t.Address + t.Count;
                if (cur != null && t.Address <= cur.Start + cur.Count + gap && end - cur.Start <= max)
                {
                    cur = cur with { Count = Math.Max(cur.Count, end - cur.Start) };
                    cur.Tags.Add(t);
                    res[^1] = cur;
                }
                else
                {
                    cur = new Block(g.Key.Device, g.Key.Area, t.Address, t.Count, new List<TagConfig> { t });
                    res.Add(cur);
                }
            }
        }
        return res;
    }

    private ModbusTcpClient Client(string device)
    {
        if (_clients.TryGetValue(device, out var c)) return c;
        var d = _devices.GetValueOrDefault(device) ?? throw new ModbusException($"Tanımsız cihaz {device}");
        return _clients[device] = new ModbusTcpClient(d.Host, d.Port, d.UnitId, d.TimeoutMs);
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        log.LogInformation("Tarama başladı: {Tags} tag, {Blocks} blok, {Poll} ms, simülasyon={Sim}", cfg.Tags.Count, _blocks.Count, cfg.PollMs, cfg.Simulate);
        if (cfg.Simulate) foreach (var t in cfg.Tags) _values[t.Name] = t.Type == "BOOL" ? false : 0.0;
        string? lastLogged = null;
        while (!ct.IsCancellationRequested)
        {
            var started = DateTime.UtcNow;
            try
            {
                if (cfg.Simulate) Simulate();
                else
                {
                    foreach (var b in _blocks) await ReadBlockAsync(b, ct);
                    _connected = true;
                    _error = null;
                    lastLogged = null;
                }
                _time = DateTime.UtcNow;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                _connected = false;
                _error = ex.Message;
                if (lastLogged != ex.Message) { log.LogWarning("Okuma hatası: {Msg}", ex.Message); lastLogged = ex.Message; }
                foreach (var c in _clients.Values) await c.CloseAsync();
                await Task.Delay(Math.Max(cfg.PollMs, 2000), ct); // bağlantı koptuysa yavaş dene
                continue;
            }
            var wait = cfg.PollMs - (int)(DateTime.UtcNow - started).TotalMilliseconds;
            if (wait > 0) await Task.Delay(wait, ct);
        }
        foreach (var c in _clients.Values) await c.DisposeAsync();
    }

    private async Task ReadBlockAsync(Block b, CancellationToken ct)
    {
        var client = Client(b.Device);
        var order = _devices[b.Device].WordOrder;
        if (b.Area == "coil")
        {
            var bits = await client.ReadCoilsAsync(b.Start, b.Count, ct);
            foreach (var t in b.Tags) _values[t.Name] = bits[t.Address - b.Start];
            return;
        }
        var regs = await client.ReadHoldingRegistersAsync(b.Start, b.Count, ct);
        foreach (var t in b.Tags)
        {
            var i = t.Address - b.Start;
            _values[t.Name] = Decode(t, regs[i], t.Count == 2 ? regs[i + 1] : (ushort)0, order);
        }
    }

    public static object Decode(TagConfig t, ushort r0, ushort r1, string order)
    {
        if (t.Bit is int bit) return ((r0 >> bit) & 1) == 1;
        var (lo, hi) = order == "HighFirst" ? (r1, r0) : (r0, r1);
        var u32 = (uint)(lo | (hi << 16));
        return t.Type switch
        {
            "BOOL" => r0 != 0,
            "INT" => (double)(short)r0,
            "UINT" or "WORD" => (double)r0,
            "DINT" => (double)(int)u32,
            "UDINT" or "DWORD" => (double)u32,
            "REAL" => Math.Round(BitConverter.UInt32BitsToSingle(u32), 4),
            _ => (double)r0,
        };
    }

    public static ushort[] Encode(TagConfig t, double v, string order)
    {
        uint u32 = t.Type switch
        {
            "REAL" => BitConverter.SingleToUInt32Bits((float)v),
            "DINT" => unchecked((uint)(int)Math.Round(v)),
            _ => (uint)Math.Round(v),
        };
        if (t.Count == 1)
        {
            var w = t.Type == "INT" ? unchecked((ushort)(short)Math.Round(v)) : (ushort)Math.Clamp(Math.Round(v), 0, 65535);
            return new[] { w };
        }
        var lo = (ushort)(u32 & 0xFFFF);
        var hi = (ushort)(u32 >> 16);
        return order == "HighFirst" ? new[] { hi, lo } : new[] { lo, hi };
    }

    public async Task WriteAsync(string name, double value, CancellationToken ct)
    {
        if (!_tags.TryGetValue(name, out var t)) throw new KeyNotFoundException($"Tag yok: {name}");
        if (t.Access != "RW") throw new UnauthorizedAccessException($"{name} salt okunur");
        if (t.Type != "BOOL") ValidateRange(t, value);
        log.LogInformation("Yaz {Tag} = {Val}", name, value);
        if (cfg.Simulate)
        {
            _values[name] = t.Type == "BOOL" ? value != 0 : value;
            return;
        }
        var c = Client(t.Device);
        var order = _devices[t.Device].WordOrder;
        if (t.Area == "coil") await c.WriteCoilAsync(t.Address, value != 0, ct);
        else if (t.Bit is int bit)
        {
            // kelime içindeki bit: oku-değiştir-yaz
            var r = (await c.ReadHoldingRegistersAsync(t.Address, 1, ct))[0];
            var nv = value != 0 ? (ushort)(r | (1 << bit)) : (ushort)(r & ~(1 << bit));
            await c.WriteRegisterAsync(t.Address, nv, ct);
        }
        else
        {
            var regs = Encode(t, value, order);
            if (regs.Length == 1) await c.WriteRegisterAsync(t.Address, regs[0], ct);
            else await c.WriteRegistersAsync(t.Address, regs, ct);
        }
        _values[name] = t.Type == "BOOL" ? value != 0 : value;
    }

    private static void ValidateRange(TagConfig t, double v)
    {
        var (min, max) = t.Type switch
        {
            "INT" => (short.MinValue, (double)short.MaxValue),
            "UINT" or "WORD" => (0d, ushort.MaxValue),
            "DINT" => (int.MinValue, int.MaxValue),
            "UDINT" or "DWORD" => (0d, uint.MaxValue),
            _ => (double.MinValue, double.MaxValue),
        };
        if (double.IsNaN(v) || v < min || v > max) throw new ArgumentOutOfRangeException(null, $"{t.Name}: {v} aralık dışı ({min}..{max})");
    }

    private void Simulate()
    {
        foreach (var t in cfg.Tags)
        {
            if (t.Access == "RW" || t.Type == "BOOL") continue;
            var prev = _values.TryGetValue(t.Name, out var o) && o is double d ? d : 50;
            _values[t.Name] = Math.Round(Math.Clamp(prev + (_rnd.NextDouble() - 0.5) * 6, 0, 100), 2);
        }
    }
}
