using System.Text.Json;
using System.Text.Json.Nodes;
using AiPro.Scada;

// Windows hizmeti olarak çalışırken çalışma dizini System32'dir: içerik kökü exe klasörü olmalı
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = AppContext.BaseDirectory,
    WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot"),
});
builder.Host.UseWindowsService(o => o.ServiceName = "AiProScada");

var cfg = ScadaConfig.Load();
var urls = Environment.GetEnvironmentVariable("ASPNETCORE_URLS");
builder.WebHost.UseUrls(string.IsNullOrEmpty(urls) ? $"http://0.0.0.0:{cfg.HttpPort}" : urls);
builder.Services.AddSingleton(cfg);
builder.Services.AddSingleton<TagEngine>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<TagEngine>());
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.DictionaryKeyPolicy = null; // tag adları olduğu gibi
});

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/config", (ScadaConfig c) => Results.Json(new
{
    c.Title, c.PollMs, c.Width, c.Height, c.Simulate,
    editKey = !string.IsNullOrEmpty(c.EditKey),
    pages = c.Pages ?? new JsonArray(),
    tags = c.Tags.Select(t => new { t.Name, t.Type, t.Access, t.Comment }),
}));

app.MapGet("/api/values", (TagEngine e) => Results.Json(e.Snapshot()));
app.MapGet("/api/status", (TagEngine e) => Results.Json(e.Status()));

app.MapPost("/api/write", async (WriteRequest req, TagEngine e, CancellationToken ct) =>
{
    double v = req.Value.ValueKind switch
    {
        JsonValueKind.True => 1,
        JsonValueKind.False => 0,
        JsonValueKind.Number => req.Value.GetDouble(),
        JsonValueKind.String when double.TryParse(req.Value.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d) => d,
        _ => double.NaN,
    };
    if (double.IsNaN(v)) return Results.BadRequest("Geçersiz değer");
    try { await e.WriteAsync(req.Tag, v, ct); return Results.Json(new { ok = true }); }
    catch (KeyNotFoundException ex) { return Results.NotFound(ex.Message); }
    catch (UnauthorizedAccessException ex) { return Results.Json(new { error = ex.Message }, statusCode: 403); }
    catch (ArgumentOutOfRangeException ex) { return Results.BadRequest(ex.Message); }
    catch (ModbusException ex) { return Results.Json(new { error = ex.Message }, statusCode: 502); }
});

app.MapPut("/api/pages", async (HttpRequest req, ScadaConfig c) =>
{
    if (!string.IsNullOrEmpty(c.EditKey) && req.Headers["X-Edit-Key"] != c.EditKey) return Results.Json(new { error = "Şifre hatalı" }, statusCode: 401);
    var node = await JsonNode.ParseAsync(req.Body);
    if (node is not JsonArray) return Results.BadRequest("Sayfa listesi bekleniyor");
    ScadaConfig.SavePages(node);
    c.Pages = node;
    return Results.Json(new { ok = true });
});

app.Logger.LogInformation("AiPro Web SCADA: {Title}, http port {Port}, yapılandırma {Path}", cfg.Title, cfg.HttpPort, ScadaConfig.FilePath);
app.Run();

record WriteRequest(string Tag, JsonElement Value);
