using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace AiPro.Scada;

public sealed class DeviceConfig
{
    public string Id { get; set; } = "plc1";
    public string Host { get; set; } = "192.168.1.10";
    public int Port { get; set; } = 502;
    public byte UnitId { get; set; } = 255;
    /// <summary>LowFirst: 32 bit değerde düşük kelime önce (Schneider M221/M241 varsayılanı)</summary>
    public string WordOrder { get; set; } = "LowFirst";
    public string? Family { get; set; }
    public int TimeoutMs { get; set; } = 2000;
}

public sealed class TagConfig
{
    public string Name { get; set; } = "";
    public string Device { get; set; } = "plc1";
    /// <summary>"coil" veya "hr" (holding register)</summary>
    public string Area { get; set; } = "hr";
    public int Address { get; set; }
    public int? Bit { get; set; }
    public string Type { get; set; } = "INT";
    public string Access { get; set; } = "R";
    public string Comment { get; set; } = "";
    public string? PlcAddress { get; set; }

    [JsonIgnore] public int Count => Area == "coil" || Bit.HasValue ? 1 : Type is "DINT" or "UDINT" or "DWORD" or "REAL" ? 2 : 1;
}

public sealed class ScadaConfig
{
    public string Title { get; set; } = "Web SCADA";
    public int HttpPort { get; set; } = 8080;
    public int PollMs { get; set; } = 500;
    public bool Simulate { get; set; }
    public int Width { get; set; } = 1024;
    public int Height { get; set; } = 640;
    /// <summary>Boş değilse sayfa düzenini kaydetmek için X-Edit-Key başlığında istenir</summary>
    public string? EditKey { get; set; }
    public List<DeviceConfig> Devices { get; set; } = new();
    public List<TagConfig> Tags { get; set; } = new();
    /// <summary>Sayfalar servis için opaktır; tarayıcıdaki çalışma zamanı yorumlar</summary>
    public JsonNode? Pages { get; set; }

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    public static string FilePath => Path.Combine(AppContext.BaseDirectory, "scada-config.json");

    public static ScadaConfig Load()
    {
        var path = FilePath;
        if (!File.Exists(path)) throw new FileNotFoundException($"Yapılandırma bulunamadı: {path}");
        var cfg = JsonSerializer.Deserialize<ScadaConfig>(File.ReadAllText(path), Json) ?? new ScadaConfig();
        if (cfg.Devices.Count == 0) cfg.Devices.Add(new DeviceConfig());
        cfg.PollMs = Math.Clamp(cfg.PollMs, 50, 60_000);
        return cfg;
    }

    private static readonly object FileLock = new();

    /// <summary>Sadece "pages" alanını değiştirerek dosyayı yazar (diğer alanlar ve biçim korunur)</summary>
    public static void SavePages(JsonNode pages)
    {
        lock (FileLock)
        {
            var path = FilePath;
            var root = JsonNode.Parse(File.ReadAllText(path), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true })!.AsObject();
            root["pages"] = pages.DeepClone();
            if (File.Exists(path)) File.Copy(path, path + ".bak", overwrite: true);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, root.ToJsonString(Json));
            File.Move(tmp, path, overwrite: true);
        }
    }
}
