using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MountainSkyline360;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

internal sealed class MainForm : Form
{
    private readonly WebView2 _webView;
    private readonly LocalAppServer _server;
    private string _lastSaveDir;

    public MainForm()
    {
        Text = "山の稜線・天体出没・THETA 360°画像出力シミュレーター";
        Width = 1440;
        Height = 920;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(7, 13, 25);

        _lastSaveDir = Environment.GetFolderPath(Environment.SpecialFolder.MyPictures);

        var webRoot = FindWebRoot();
        if (webRoot is null)
        {
            MessageBox.Show(
                "index.html が見つかりませんでした。\nMountainSkyline360.exe を index.html と同じフォルダに配置して起動してください。",
                "起動エラー",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            Environment.Exit(1);
        }

        _server = new LocalAppServer(webRoot, HandleSaveThetaAsync);
        _server.Start();

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(7, 13, 25),
        };
        Controls.Add(_webView);

        Load += async (_, _) => await InitWebViewAsync();
        FormClosed += (_, _) => _server.Dispose();
    }

    private static string? FindWebRoot()
    {
        var candidates = new List<string>
        {
            AppContext.BaseDirectory,
            Directory.GetCurrentDirectory(),
        };

        foreach (var start in candidates.ToArray())
        {
            var dir = new DirectoryInfo(start);
            for (int i = 0; i < 6 && dir != null; i++)
            {
                if (File.Exists(Path.Combine(dir.FullName, "index.html")))
                {
                    return dir.FullName;
                }
                dir = dir.Parent;
            }
        }
        return null;
    }

    private async Task InitWebViewAsync()
    {
        try
        {
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MountainSkyline360",
                "WebView2"
            );
            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            // デスクトップEXEフラグをページ読み込み前に注入
            await _webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(
                "window.__MOUNTAIN_DESKTOP_EXE__ = true;"
            );

            // 位置情報(GPS)などの権限要求を許可
            _webView.CoreWebView2.PermissionRequested += (_, args) =>
            {
                if (args.PermissionKind == CoreWebView2PermissionKind.Geolocation)
                {
                    args.State = CoreWebView2PermissionState.Allow;
                }
            };

            _webView.Source = new Uri(_server.BaseUrl);
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"WebView2 の初期化に失敗しました。\n{ex.Message}",
                "エラー",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }

    private Task<SaveResult> HandleSaveThetaAsync(string suggestedFilename, byte[] data)
    {
        var tcs = new TaskCompletionSource<SaveResult>();

        BeginInvoke(() =>
        {
            try
            {
                var safeName = string.IsNullOrWhiteSpace(suggestedFilename)
                    ? "THETA360.jpg"
                    : Path.GetFileName(suggestedFilename);
                var isPng = safeName.EndsWith(".png", StringComparison.OrdinalIgnoreCase);

                using var dlg = new SaveFileDialog
                {
                    Title = "THETA 360° 全天球画像の保存先を選択",
                    InitialDirectory = Directory.Exists(_lastSaveDir)
                        ? _lastSaveDir
                        : Environment.GetFolderPath(Environment.SpecialFolder.MyPictures),
                    FileName = safeName,
                    Filter = isPng
                        ? "PNG 360°画像 (*.png)|*.png|すべてのファイル (*.*)|*.*"
                        : "RICOH THETA互換 360° JPEG (*.jpg;*.jpeg)|*.jpg;*.jpeg|すべてのファイル (*.*)|*.*",
                    DefaultExt = isPng ? "png" : "jpg",
                    OverwritePrompt = true,
                };

                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.FileName))
                {
                    File.WriteAllBytes(dlg.FileName, data);
                    var dir = Path.GetDirectoryName(dlg.FileName);
                    if (!string.IsNullOrEmpty(dir)) _lastSaveDir = dir;
                    tcs.SetResult(new SaveResult(true, false, dlg.FileName, null));
                }
                else
                {
                    tcs.SetResult(new SaveResult(false, true, null, null));
                }
            }
            catch (Exception ex)
            {
                tcs.SetResult(new SaveResult(false, false, null, ex.Message));
            }
        });

        return tcs.Task;
    }
}

internal sealed record SaveResult(bool saved, bool cancelled, string? path, string? error);

internal sealed class LocalAppServer : IDisposable
{
    private readonly string _webRoot;
    private readonly Func<string, byte[], Task<SaveResult>> _onSaveTheta;
    private readonly HttpListener _listener = new();
    private readonly CancellationTokenSource _cts = new();

    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".css"]  = "text/css; charset=utf-8",
        [".js"]   = "application/javascript; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".png"]  = "image/png",
        [".jpg"]  = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".svg"]  = "image/svg+xml",
        [".ico"]  = "image/x-icon",
    };

    public string BaseUrl { get; private set; } = string.Empty;

    public LocalAppServer(string webRoot, Func<string, byte[], Task<SaveResult>> onSaveTheta)
    {
        _webRoot = Path.GetFullPath(webRoot);
        _onSaveTheta = onSaveTheta;
    }

    public void Start()
    {
        int port = GetFreeTcpPort();
        BaseUrl = $"http://127.0.0.1:{port}/";
        _listener.Prefixes.Add(BaseUrl);
        _listener.Start();
        _ = Task.Run(() => AcceptLoopAsync(_cts.Token));
    }

    private static int GetFreeTcpPort()
    {
        using var sock = new TcpListener(IPAddress.Loopback, 0);
        sock.Start();
        return ((IPEndPoint)sock.LocalEndpoint).Port;
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await _listener.GetContextAsync().ConfigureAwait(false);
            }
            catch
            {
                break;
            }
            _ = Task.Run(() => HandleRequestAsync(ctx), ct);
        }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx)
    {
        try
        {
            var req = ctx.Request;
            var res = ctx.Response;
            res.Headers["Cache-Control"] = "no-cache";

            var pathOnly = req.Url?.AbsolutePath ?? "/";

            // THETA 360°画像ネイティブ保存API
            if (req.HttpMethod.Equals("POST", StringComparison.OrdinalIgnoreCase) &&
                pathOnly.Equals("/api/save-theta", StringComparison.OrdinalIgnoreCase))
            {
                var filename = req.QueryString["filename"] ?? "THETA360.jpg";
                using var ms = new MemoryStream();
                await req.InputStream.CopyToAsync(ms).ConfigureAwait(false);
                var result = await _onSaveTheta(filename, ms.ToArray()).ConfigureAwait(false);

                var jsonBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(result));
                res.StatusCode = 200;
                res.ContentType = "application/json; charset=utf-8";
                res.ContentLength64 = jsonBytes.Length;
                await res.OutputStream.WriteAsync(jsonBytes).ConfigureAwait(false);
                res.Close();
                return;
            }

            if (!req.HttpMethod.Equals("GET", StringComparison.OrdinalIgnoreCase) &&
                !req.HttpMethod.Equals("HEAD", StringComparison.OrdinalIgnoreCase))
            {
                res.StatusCode = 405;
                res.Close();
                return;
            }

            var rel = Uri.UnescapeDataString(pathOnly).TrimStart('/');
            if (string.IsNullOrEmpty(rel)) rel = "index.html";
            var fullPath = Path.GetFullPath(Path.Combine(_webRoot, rel.Replace('/', Path.DirectorySeparatorChar)));

            if (!fullPath.StartsWith(_webRoot, StringComparison.OrdinalIgnoreCase))
            {
                res.StatusCode = 403;
                res.Close();
                return;
            }

            if (!File.Exists(fullPath))
            {
                res.StatusCode = 404;
                res.Close();
                return;
            }

            var ext = Path.GetExtension(fullPath);
            res.ContentType = MimeTypes.TryGetValue(ext, out var mime) ? mime : "application/octet-stream";
            var bytes = req.HttpMethod.Equals("HEAD", StringComparison.OrdinalIgnoreCase)
                ? Array.Empty<byte>()
                : await File.ReadAllBytesAsync(fullPath).ConfigureAwait(false);
            res.StatusCode = 200;
            res.ContentLength64 = bytes.Length;
            if (bytes.Length > 0)
            {
                await res.OutputStream.WriteAsync(bytes).ConfigureAwait(false);
            }
            res.Close();
        }
        catch
        {
            try { ctx.Response.Close(); } catch { }
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _listener.Stop(); } catch { }
        try { _listener.Close(); } catch { }
        _cts.Dispose();
    }
}
