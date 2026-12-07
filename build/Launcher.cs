// petalwave.exe — programa propio: arranca el servidor Node oculto y muestra la interfaz
// en una ventana nativa de Windows (WebView2). Al cerrar la ventana, apaga el servidor.
// Si WebView2 no estuviera disponible, usa como respaldo un navegador en modo app.
using System;
using System.Collections.Generic;
using System.Text;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Petalwave")]
[assembly: AssemblyProduct("Petalwave")]
[assembly: AssemblyDescription("Descargador y reproductor de YouTube / YouTube Music")]
[assembly: AssemblyVersion("2.0.0.0")]

static class Launcher
{
#if PWTEST
    public const string Url = "http://127.0.0.1:3743";
    const string Tag = "-prueba";
#else
    public const string Url = "http://127.0.0.1:3737";
    const string Tag = "";
#endif
    public const string Title = "Petalwave";

    public static string AppDir { get { return AppDomain.CurrentDomain.BaseDirectory; } }
    public static string LibDir { get { return Path.Combine(AppDir, "lib"); } }
    public static string DataDir()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "petalwave" + Tag);
    }

    public static void Trace(string msg)
    {
        try { File.AppendAllText(Path.Combine(DataDir(), "launcher.log"), DateTime.Now.ToString("HH:mm:ss ") + msg + Environment.NewLine); } catch { }
    }

    [STAThread]
    static int Main()
    {
        // las DLL de WebView2 viven en .\lib: resolverlas desde ahí
        AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
        {
            var f = Path.Combine(LibDir, new AssemblyName(e.Name).Name + ".dll");
            return File.Exists(f) ? Assembly.LoadFrom(f) : null;
        };
        try { Directory.CreateDirectory(DataDir()); File.WriteAllText(Path.Combine(DataDir(), "launcher.log"), ""); } catch { }
        try { return Run(); }
        catch (Exception ex)
        {
            Trace("ERROR " + ex);
            MessageBox.Show("Error inesperado:\n" + ex.Message + "\n\nDetalle en " + Path.Combine(DataDir(), "launcher.log"), Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool Alive()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Url + "/api/status");
            req.Timeout = 1500;
            req.Proxy = null;
            using (var res = (HttpWebResponse)req.GetResponse()) return res.StatusCode == HttpStatusCode.OK;
        }
        catch { return false; }
    }

    static string FindInPath(string exe, params string[] extra)
    {
        foreach (var c in extra) if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
        var path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var d in path.Split(';'))
        {
            try { var f = Path.Combine(d.Trim(), exe); if (File.Exists(f)) return f; } catch { }
        }
        return null;
    }

    // una sola ventana de petalwave: si ya está abierto (aunque esté escondido en la bandeja), se muestra ese
    public static Mutex Single;
    public static EventWaitHandle ShowSignal;

    // ---------- servidor local (oculto) ----------
    // el de esta ventana (si lo arrancó ella); se cierra al cerrar la ventana
    static Process server;
    static StreamWriter log;
    static volatile bool closing;
    static bool StartServer(string data, bool quiet = false)
    {
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        // versión portable: Node viene dentro de la carpeta (runtime\node.exe), no hace falta instalar nada
        string bundled = Path.Combine(AppDir, "runtime", "node.exe");
        string node = File.Exists(bundled) ? bundled : FindInPath("node.exe", Path.Combine(pf, "nodejs", "node.exe"));
        if (node == null)
        {
            if (!quiet) MessageBox.Show("No se encontró Node.js.\nInstalalo desde https://nodejs.org y volvé a abrir petalwave.", Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return false;
        }
        try
        {
            var fs = new FileStream(Path.Combine(data, "server.log"), FileMode.Create, FileAccess.Write, FileShare.ReadWrite);
            log = new StreamWriter(fs) { AutoFlush = true };
        }
        catch { log = new StreamWriter(Stream.Null); }
        var psi = new ProcessStartInfo(node, "\"" + Path.Combine(AppDir, "server.js") + "\" --no-open")
        {
            WorkingDirectory = AppDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
#if PWTEST
        psi.EnvironmentVariables["PORT"] = "3743";
#endif
        server = Process.Start(psi);
        var w = log;
        server.OutputDataReceived += (s, e) => { if (e.Data != null) lock (w) w.WriteLine(e.Data); };
        server.ErrorDataReceived += (s, e) => { if (e.Data != null) lock (w) w.WriteLine(e.Data); };
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();

        for (int i = 0; i < 60 && !Alive(); i++)
        {
            if (server.HasExited) break;
            Thread.Sleep(200);
        }
        if (!Alive())
        {
            if (!quiet) MessageBox.Show("El servidor no arrancó.\nMirá el log en:\n" + Path.Combine(data, "server.log"), Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            try { if (!server.HasExited) server.Kill(); } catch { }
            return false;
        }

        return true;
    }
    // si el servidor se cae con la ventana abierta (o el que estaba se cerró solo), se vuelve a arrancar
    static void Watchdog(string data)
    {
        var t = new Thread(() =>
        {
            int misses = 0;
            while (true)
            {
                Thread.Sleep(4000);
                if (closing) return;
                if (Alive()) { misses = 0; continue; }
                if (++misses < 2) continue;
                misses = 0;
                Trace("el servidor no responde: lo vuelvo a arrancar");
                try { if (server != null && !server.HasExited) server.Kill(); } catch { }
                if (log != null) { try { log.Dispose(); } catch { } log = null; }
                try { if (closing) return; if (StartServer(data, true) && Alive()) Trace("servidor reiniciado"); } catch (Exception e) { Trace("no pude reiniciar el servidor: " + e.Message); }
            }
        }) { IsBackground = true, Name = "vigia-servidor" };
        t.Start();
    }

    static int Run()
    {
        bool first;
        Single = new Mutex(true, "Local\\petalwave-ventana" + Tag, out first);
        if (!first)
        {
            try { using (var ev = EventWaitHandle.OpenExisting("Local\\petalwave-mostrar" + Tag)) ev.Set(); } catch { }
            return 0;
        }
        ShowSignal = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\petalwave-mostrar" + Tag);
        string data = DataDir();
        if (!File.Exists(Path.Combine(AppDir, "server.js")))
        {
            MessageBox.Show("No encuentro server.js junto a petalwave.exe.\nDejá el .exe dentro de la carpeta petalwave.", Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        // ---------- ventana ----------
        // con WebView2 la ventana se abre enseguida con la animación de entrada y el servidor arranca mientras tanto
        string version;
        if (AppWindow.Available(out version))
        {
            Trace("ventana nativa con WebView2 " + version);
            var ready = new ManualResetEvent(false);
            bool ok = true;
            new Thread(() =>
            {
                try { if (!Alive() && !StartServer(data)) ok = false; else { Watchdog(data); Trace("servidor OK"); } }
                catch (Exception e) { ok = false; Trace("servidor: " + e.Message); }
                ready.Set();
            }) { IsBackground = true, Name = "arranque-servidor" }.Start();
            AppWindow.Run(Url, data, ready, () => ok);
        }
        else
        {
            if (!Alive() && !StartServer(data)) return 1;
            Watchdog(data);
            Trace("servidor OK");
            Trace("WebView2 no disponible: uso navegador en modo app");
            BrowserFallback.Run(Url, data);
        }

        closing = true;
        Trace("ventana cerrada");
        if (server != null && !server.HasExited)
        {
            // cierre ordenado: el servidor guarda biblioteca, estadísticas y ajustes antes de salir
            try
            {
                var q = (HttpWebRequest)WebRequest.Create(Url + "/api/quit");
                q.Method = "POST"; q.ContentLength = 0; q.Timeout = 1500; q.Proxy = null;
                using (q.GetResponse()) { }
            }
            catch { }
            try { if (!server.WaitForExit(3000)) server.Kill(); } catch { }
        }
        if (log != null) log.Dispose();
        return 0;
    }
}

// ventana principal: avisa cuando se pide minimizar (para convertirla en el mini reproductor en vez de esconderla)
class MainForm : Form
{
    public Func<bool> OnMinimize;
    protected override void WndProc(ref Message m)
    {
        // WM_SYSCOMMAND + SC_MINIMIZE
        if (m.Msg == 0x0112 && ((int)m.WParam & 0xFFF0) == 0xF020 && OnMinimize != null && OnMinimize()) return;
        base.WndProc(ref m);
    }
}

// ================= ventana nativa (WebView2) =================
static class AppWindow
{
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20, DWMWA_BORDER_COLOR = 34, DWMWA_CAPTION_COLOR = 35, DWMWA_TEXT_COLOR = 36;
    static readonly Color Deep = Color.FromArgb(42, 16, 36);

    public static bool Available(out string version)
    {
        version = null;
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Launcher.LibDir);
            version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            return !string.IsNullOrEmpty(version);
        }
        catch (Exception ex) { Launcher.Trace("WebView2: " + ex.Message); return false; }
    }

    static int ColorRef(Color c) { return c.R | (c.G << 8) | (c.B << 16); }

    static void SetDwm(IntPtr h, int attr, int v) { try { DwmSetWindowAttribute(h, attr, ref v, 4); } catch { } }

    // barra de título del color del tema (Windows 11)
    static void SetCaption(Form f, Color c)
    {
        if (!f.IsHandleCreated) return;
        SetDwm(f.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, 1);
        SetDwm(f.Handle, DWMWA_CAPTION_COLOR, ColorRef(c));
        SetDwm(f.Handle, DWMWA_BORDER_COLOR, ColorRef(ControlPaint.Light(c, 0.6f)));
        SetDwm(f.Handle, DWMWA_TEXT_COLOR, ColorRef(Color.FromArgb(247, 219, 230)));
    }

    static void OpenExternal(string uri)
    {
        try
        {
            var u = new Uri(uri);
            if (u.Scheme == "http" || u.Scheme == "https") Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
        }
        catch { }
    }

    // ---- recordar tamaño y posición ----
    static string BoundsFile(string data) { return Path.Combine(data, "window.txt"); }
    static void RestoreBounds(Form f, string data)
    {
        var wa = Screen.PrimaryScreen.WorkingArea;
        int w = Math.Min(1400, wa.Width - 40), h = Math.Min(900, wa.Height - 40);
        f.Bounds = new Rectangle(wa.Left + (wa.Width - w) / 2, wa.Top + (wa.Height - h) / 2, w, h);
        try
        {
            var p = File.ReadAllText(BoundsFile(data)).Trim().Split(' ');
            var r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
            bool visible = false;
            foreach (var s in Screen.AllScreens) if (s.WorkingArea.IntersectsWith(r)) visible = true;
            if (visible && r.Width >= 420 && r.Height >= 400) f.Bounds = r;
            if (p.Length > 4 && p[4] == "max") f.WindowState = FormWindowState.Maximized;
        }
        catch { }
    }
    static void SaveBounds(Rectangle r, bool max, string data)
    {
        try { File.WriteAllText(BoundsFile(data), r.X + " " + r.Y + " " + r.Width + " " + r.Height + (max ? " max" : "")); } catch { }
    }

    // selector de carpeta con el explorador moderno de Windows (truco: diálogo de archivo que acepta carpetas)
    static string PickFolder(IWin32Window owner, string title)
    {
        using (var d = new OpenFileDialog())
        {
            d.Title = string.IsNullOrEmpty(title) ? "Elegí una carpeta" : title;
            d.ValidateNames = false; d.CheckFileExists = false; d.CheckPathExists = true;
            d.FileName = "Elegir esta carpeta";
            d.Filter = "Carpetas|*.carpeta";
            if (d.ShowDialog(owner) != DialogResult.OK) return "";
            var dir = Path.GetDirectoryName(d.FileName);
            return Directory.Exists(dir) ? dir : "";
        }
    }

    // ================= inicio de sesión en YouTube Music =================
    // El usuario escribe su usuario y contraseña en la página oficial de Google (petalwave nunca los ve).
    // Al volver a YouTube con la sesión iniciada, se copian las cookies de youtube.com a cookies.txt
    // y se borran de esta ventana: así el navegador interno no las "renueva" y la copia no se vence.
    const string LoginUrl = "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26next%3Dhttps%253A%252F%252Fmusic.youtube.com%252F";
    static bool loginOpen;

    static string ToNetscape(IEnumerable<CoreWebView2Cookie> cookies)
    {
        var sb = new StringBuilder("# Netscape HTTP Cookie File\n# generado por petalwave al iniciar sesión\n");
        var epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        foreach (var c in cookies)
        {
            var dom = c.Domain;
            long exp = c.IsSession ? 0 : (long)(c.Expires.ToUniversalTime() - epoch).TotalSeconds;
            if (exp < 0) exp = 0;
            sb.Append(c.IsHttpOnly ? "#HttpOnly_" : "").Append(dom).Append('\t')
              .Append(dom.StartsWith(".") ? "TRUE" : "FALSE").Append('\t')
              .Append(string.IsNullOrEmpty(c.Path) ? "/" : c.Path).Append('\t')
              .Append(c.IsSecure ? "TRUE" : "FALSE").Append('\t')
              .Append(exp).Append('\t').Append(c.Name).Append('\t').Append(c.Value).Append('\n');
        }
        return sb.ToString();
    }

    static string PostCookies(string text)
    {
        try
        {
            var q = (HttpWebRequest)WebRequest.Create(Launcher.Url + "/api/cookies");
            q.Method = "POST"; q.ContentType = "text/plain"; q.Proxy = null; q.Timeout = 10000;
            var bytes = Encoding.UTF8.GetBytes(text);
            q.ContentLength = bytes.Length;
            using (var s = q.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
            using (q.GetResponse()) { }
            return null;
        }
        catch (WebException ex)
        {
            try { using (var r = new StreamReader(ex.Response.GetResponseStream())) return r.ReadToEnd(); } catch { return ex.Message; }
        }
        catch (Exception ex) { return ex.Message; }
    }

    static void ShowLogin(Form owner, CoreWebView2Environment env, Action<string> send)
    {
        if (loginOpen) return;
        loginOpen = true;
        var f = new Form
        {
            Text = "Iniciar sesión en YouTube y YouTube Music — petalwave",
            Size = new Size(540, 780), StartPosition = FormStartPosition.CenterParent,
            BackColor = Color.White, Icon = owner.Icon, MinimizeBox = false, ShowInTaskbar = true,
        };
        var w = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
        f.Controls.Add(w);
        bool done = false;
        f.Shown += async (s, e) =>
        {
            try
            {
                await w.EnsureCoreWebView2Async(env);
                var c = w.CoreWebView2;
                c.Settings.AreDevToolsEnabled = false;
                c.Settings.IsPasswordAutosaveEnabled = false;   // petalwave no guarda tu contraseña
                c.Settings.IsGeneralAutofillEnabled = false;
                c.NewWindowRequested += (a, b) => { b.Handled = true; c.Navigate(b.Uri); };
                c.CookieManager.DeleteAllCookies();             // empezar sin sesiones viejas
                c.NavigationCompleted += async (a, b) =>
                {
                    if (done) return;
                    Uri u;
                    if (!Uri.TryCreate(c.Source, UriKind.Absolute, out u) || !u.Host.EndsWith("youtube.com")) return;
                    var all = new Dictionary<string, CoreWebView2Cookie>();
                    foreach (var site in new[] { "https://www.youtube.com", "https://music.youtube.com" })
                        foreach (var ck in await c.CookieManager.GetCookiesAsync(site))
                            if (ck.Domain.TrimStart('.').EndsWith("youtube.com")) all[ck.Domain + "|" + ck.Path + "|" + ck.Name] = ck;
                    var names = new HashSet<string>();
                    foreach (var ck in all.Values) names.Add(ck.Name);
                    // sesión completa: SAPISID + __Secure-3PAPISID + SID. Si todavía no, seguir esperando.
                    if (!names.Contains("SAPISID") || !names.Contains("__Secure-3PAPISID") || !names.Contains("SID")) return;
                    done = true;
                    var err = PostCookies(ToNetscape(all.Values));
                    c.CookieManager.DeleteAllCookies();
                    Launcher.Trace("login: " + (err == null ? "ok, " + all.Count + " cookies" : "error " + err));
                    send(err == null ? "login:ok:" + all.Count : "login:err:" + err);
                    f.Close();
                };
                c.Navigate(LoginUrl);
            }
            catch (Exception ex)
            {
                Launcher.Trace("login ERROR " + ex);
                send("login:err:" + ex.Message);
                done = true; f.Close();
            }
        };
        f.FormClosed += (s, e) => { loginOpen = false; if (!done) send("login:cancel"); };
        f.Show(owner);
    }

    // ---------- me gusta de TikTok ----------
    // Una ventana con TikTok (tu sesión queda guardada en data\tiktok-web, aparte del resto). Petalwave abre tu perfil,
    // toca la pestaña "Me gusta" y baja hasta el final; ui\tiktok-page.js lee la lista tal como la carga la página
    // y manda solo video + canción + artista. La contraseña la escribís en la página de TikTok: Petalwave no la ve.
    // para el registro: solo sitio y camino (sin lo que va después de "?", que puede traer datos de la sesión)
    static string SafeUrl(string url) { Uri u; return Uri.TryCreate(url ?? "", UriKind.Absolute, out u) ? u.Host + u.AbsolutePath : "?"; }
    static bool tiktokOpen;
    static CoreWebView2Environment tiktokEnv;
    static async void ShowTikTok(Form owner, string data, Action<string> send, bool logout)
    {
        if (tiktokOpen) return;
        tiktokOpen = true;
        var f = new Form
        {
            Text = "Me gusta de TikTok — petalwave (iniciá sesión si te lo pide)",
            Size = new Size(560, 820), StartPosition = FormStartPosition.CenterParent,
            BackColor = Color.White, Icon = owner.Icon, MinimizeBox = true, ShowInTaskbar = true,
        };
        var w = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
        f.Controls.Add(w);
        bool finished = false, driving = false;
        DateTime lastProfile = DateTime.MinValue;
        Action<string> finish = (why) =>
        {
            if (finished) return;
            finished = true;
            send("tiktok:" + why);
            try { f.BeginInvoke((Action)(() => f.Close())); } catch { }
        };
        f.FormClosed += (s, e) => { tiktokOpen = false; if (!finished) { finished = true; send("tiktok:cancel"); } };
        f.Show(owner);
        try
        {
            if (tiktokEnv == null) tiktokEnv = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "tiktok-web"));
            await w.EnsureCoreWebView2Async(tiktokEnv);
            var c = w.CoreWebView2;
            c.Settings.AreDevToolsEnabled = false;
            c.Settings.IsPasswordAutosaveEnabled = false;
            c.Settings.IsGeneralAutofillEnabled = false;
            if (logout) c.CookieManager.DeleteAllCookies();
            // "Continuar con Google / Facebook / Apple" abre una ventanita que al terminar le avisa a TikTok (window.opener):
            // tiene que ser una ventana de verdad, no cargarla encima de TikTok (si no, queda en blanco y no hay sesión)
            c.NewWindowRequested += async (a, b) =>
            {
                var def = b.GetDeferral();
                try
                {
                    Launcher.Trace("tiktok: ventana aparte " + SafeUrl(b.Uri));
                    var pf = new Form { Text = "Iniciar sesión — TikTok (petalwave)", Size = new Size(520, 720), StartPosition = FormStartPosition.CenterParent, Icon = owner.Icon, BackColor = Color.White };
                    var pw = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
                    pf.Controls.Add(pw);
                    pf.Show(f);
                    await pw.EnsureCoreWebView2Async(tiktokEnv);
                    var pc = pw.CoreWebView2;
                    pc.Settings.AreDevToolsEnabled = false;
                    pc.Settings.IsPasswordAutosaveEnabled = false;
                    pc.Settings.IsGeneralAutofillEnabled = false;
                    pc.WindowCloseRequested += (x, y) => { try { pf.Close(); } catch { } };
                    pc.NavigationCompleted += (x, y) => Launcher.Trace("tiktok: ventana aparte en " + SafeUrl(pc.Source) + (y.IsSuccess ? "" : " (error " + y.WebErrorStatus + ")"));
                    b.NewWindow = pc;
                    b.Handled = true;
                }
                catch (Exception ex) { Launcher.Trace("tiktok: no pude abrir la ventana aparte " + ex.Message); b.Handled = true; c.Navigate(b.Uri); }
                finally { def.Complete(); }
            };
            var page = File.ReadAllText(Path.Combine(Launcher.AppDir, "ui", "tiktok-page.js"));
            await c.AddScriptToExecuteOnDocumentCreatedAsync(page);
            c.WebMessageReceived += (a, b) =>
            {
                string m; try { m = b.TryGetWebMessageAsString(); } catch { return; }
                if (string.IsNullOrEmpty(m) || m.Length > 4000000) return;
                Uri src; if (!Uri.TryCreate(c.Source, UriKind.Absolute, out src) || !src.Host.EndsWith("tiktok.com")) return;
                Launcher.Trace("tiktok: " + (m.Contains("\"k\":\"items\"") ? "lista recibida (" + m.Length + " bytes)" : m.Length < 80 ? m : "mensaje"));
                send("tiktok:data:" + m);
                if (m.Contains("\"k\":\"end\"") || (m.Contains("\"k\":\"items\"") && m.Contains("\"more\":false"))) finish("done");
                else if (m.Contains("\"k\":\"notab\"")) finish("notab");
            };
            c.NavigationCompleted += async (a, b) =>
            {
                Launcher.Trace("tiktok: " + SafeUrl(c.Source) + (b.IsSuccess ? "" : " (error " + b.WebErrorStatus + ")"));
                if (finished) return;
                Uri u; if (!Uri.TryCreate(c.Source, UriKind.Absolute, out u) || !u.Host.EndsWith("tiktok.com")) return;
                var path = u.AbsolutePath;
                if (path.StartsWith("/@") && !driving)
                {
                    driving = true;
                    send("tiktok:user:" + Uri.UnescapeDataString(path.Substring(2).Split('/')[0]));
                    f.Text = "Me gusta de TikTok — leyendo tu lista… (dejá la ventana abierta)";
                    try { Launcher.Trace("tiktok: recorrer → " + await c.ExecuteScriptAsync("typeof window.__pwDrive==='function'?window.__pwDrive():'sin script'")); } catch (Exception ex) { Launcher.Trace("tiktok: recorrer falló " + ex.Message); }
                }
                else if (!path.StartsWith("/@") && !path.Contains("login") && !path.Contains("signup") && (DateTime.Now - lastProfile).TotalSeconds > 8)
                {
                    lastProfile = DateTime.Now;
                    // ¿hay sesión? (sin sesión, /profile manda al inicio: hay que ir a iniciar sesión y esperar ahí)
                    bool logged = false;
                    try { foreach (var ck in await c.CookieManager.GetCookiesAsync("https://www.tiktok.com")) if (ck.Name == "sessionid" || ck.Name == "sid_tt") logged = true; } catch { }
                    if (logged) c.Navigate("https://www.tiktok.com/profile");
                    else { f.Text = "Me gusta de TikTok — iniciá sesión (Petalwave no ve tu contraseña)"; c.Navigate("https://www.tiktok.com/login?redirect_url=https%3A%2F%2Fwww.tiktok.com%2Fprofile"); }
                }
            };
            c.Navigate("https://www.tiktok.com/profile");
        }
        catch (Exception ex)
        {
            Launcher.Trace("tiktok ERROR " + ex);
            send("tiktok:err:" + ex.Message);
            finished = true; f.Close();
        }
    }

    // la animación de entrada, sola (sin servidor): se arma con el mismo dibujo y estilos de index.html y ui/app.css
    // (entre las marcas <!--intro--> y /*intro*/), así queda igual a la que sigue en la página de la app.
    static string IntroHtml(string data)
    {
        try
        {
            var set = Path.Combine(data, "settings.json");
            if (File.Exists(set) && System.Text.RegularExpressions.Regex.IsMatch(File.ReadAllText(set), @"""intro""\s*:\s*false")) return null;   // la apagaste
            string html = File.ReadAllText(Path.Combine(Launcher.AppDir, "index.html"), Encoding.UTF8);
            string css = File.ReadAllText(Path.Combine(Launcher.AppDir, "ui", "app.css"), Encoding.UTF8);
            if (File.Exists(set) && System.Text.RegularExpressions.Regex.IsMatch(File.ReadAllText(set), @"""introSound""\s*:\s*false"))   // sonido de entrada apagado
                html = System.Text.RegularExpressions.Regex.Replace(html, "<script id=\"inSnd\">[\\s\\S]*?</script>", "");
            int a = html.IndexOf("<!--intro-->"), b = html.IndexOf("<!--/intro-->"), c = css.IndexOf("/*intro*/"), d = css.IndexOf("/*/intro*/");
            if (a < 0 || b < a || c < 0 || d < c) return null;
            return "<!doctype html><html><head><meta charset=\"utf-8\"><style>html,body{margin:0;height:100%;background:#0d0709;overflow:hidden}" + css.Substring(c, d - c) +
                "</style></head><body>" + html.Substring(a, b - a) + "</body></html>";
        }
        catch { return null; }
    }

    public static void Run(string url, string data, WaitHandle serverReady, Func<bool> serverOk)
    {
        Application.EnableVisualStyles();
        var form = new MainForm
        {
            Text = Launcher.Title,
            BackColor = Deep,
            StartPosition = FormStartPosition.Manual,
            MinimumSize = new Size(420, 480),
            KeyPreview = false,
        };
        // ícono directo del archivo (no de la caché de Windows, que puede quedar con uno viejo)
        try
        {
            var ico = Path.Combine(Launcher.AppDir, "build", "icon.ico");
            form.Icon = File.Exists(ico) ? new Icon(ico) : Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { } }
        RestoreBounds(form, data);

        var web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Deep };
        form.Controls.Add(web);
        form.HandleCreated += (s, e) => SetCaption(form, Deep);

        CoreWebView2 coreRef = null;
        Action<string> send = (msg) => { try { if (coreRef != null) coreRef.PostWebMessageAsString(msg); } catch { } };

        // ---- modos: mini reproductor (chico y siempre visible) y pantalla completa sin bordes ----
        bool mini = false, full = false;
        Rectangle normal = form.Bounds;
        FormWindowState normalState = form.WindowState;
        Action remember = () =>
        {
            normalState = form.WindowState;
            normal = form.WindowState == FormWindowState.Normal ? form.Bounds : form.RestoreBounds;
        };
        Action restore = () =>
        {
            form.FormBorderStyle = FormBorderStyle.Sizable;
            form.TopMost = false;
            form.WindowState = FormWindowState.Normal;
            form.MinimumSize = new Size(420, 480);
            form.Bounds = normal;
            if (normalState == FormWindowState.Maximized) form.WindowState = FormWindowState.Maximized;
        };
        Action<bool> setFull = null, setMini = null;
        setFull = (on) =>
        {
            if (on == full) return;
            if (on)
            {
                if (mini) { mini = false; restore(); }
                remember();
                form.WindowState = FormWindowState.Normal;
                form.FormBorderStyle = FormBorderStyle.None;
                form.WindowState = FormWindowState.Maximized;
            }
            else restore();
            full = on;
        };
        // ---- mini reproductor: la ventana se encoge (animada) en una "pastilla" pegada a un borde de la pantalla;
        // al pasar el mouse se agranda en una tarjeta con controles. La posición la elige cada uno (o la arrastra).
        bool miniCard = false, minToMini = true;
        string miniPos = "top";
        Point miniFree = Point.Empty;
        string miniFile = Path.Combine(data, "mini.txt");
        try { var mp = File.ReadAllText(miniFile).Trim().Split(' '); if (mp.Length >= 2) miniFree = new Point(int.Parse(mp[0]), int.Parse(mp[1])); } catch { }
        float dpi = 1f; try { using (var g = form.CreateGraphics()) dpi = g.DpiX / 96f; } catch { }
        Func<int, int> S = (v) => (int)Math.Round(v * dpi);
        Func<Rectangle> miniArea = () => miniPos == "free" && miniFree != Point.Empty ? Screen.FromPoint(miniFree).WorkingArea : Screen.FromRectangle(normal).WorkingArea;
        Func<bool> growsUp = () =>
        {
            if (miniPos.StartsWith("bottom")) return true;
            if (miniPos == "free") { var a = miniArea(); return miniFree.Y > a.Top + a.Height / 2; }
            return false;
        };
        Func<bool, Rectangle> miniRect = (card) =>
        {
            var wa = miniArea();
            int w = S(360), ph = S(62), h = card ? S(252) : ph, m = S(miniPos == "top" ? 6 : 12);
            int x;
            if (miniPos == "top-left" || miniPos == "bottom-left") x = wa.Left + m;
            else if (miniPos == "top-right" || miniPos == "bottom-right") x = wa.Right - w - m;
            else if (miniPos == "free" && miniFree != Point.Empty) x = miniFree.X;
            else x = wa.Left + (wa.Width - w) / 2;
            int pillTop = miniPos == "free" && miniFree != Point.Empty ? miniFree.Y : miniPos.StartsWith("bottom") ? wa.Bottom - ph - m : wa.Top + m;
            int y = growsUp() ? pillTop + ph - h : pillTop;
            x = Math.Max(wa.Left, Math.Min(x, wa.Right - w));
            y = Math.Max(wa.Top, Math.Min(y, wa.Bottom - h));
            return new Rectangle(x, y, w, h);
        };
        // animación suave del tamaño y la posición de la ventana (cúbica, ~60 cuadros por segundo)
        var anim = new System.Windows.Forms.Timer { Interval = 15 };
        Rectangle animFrom = Rectangle.Empty, animTo = Rectangle.Empty; DateTime animStart = DateTime.Now; int animMs = 1; Action animDone = null;
        anim.Tick += (s2, e2) =>
        {
            double t = Math.Min(1.0, (DateTime.Now - animStart).TotalMilliseconds / animMs);
            double k = 1 - Math.Pow(1 - t, 3);
            Func<int, int, int> L = (a, b) => (int)Math.Round(a + (b - a) * k);
            form.Bounds = new Rectangle(L(animFrom.X, animTo.X), L(animFrom.Y, animTo.Y), L(animFrom.Width, animTo.Width), L(animFrom.Height, animTo.Height));
            if (t >= 1) { anim.Stop(); var d = animDone; animDone = null; if (d != null) d(); }
        };
        Action<Rectangle, int, Action> animate = (to, ms, done) =>
        {
            anim.Stop();
            animFrom = form.Bounds; animTo = to; animMs = Math.Max(1, ms); animStart = DateTime.Now; animDone = done;
            anim.Start();
        };
        setMini = (on) =>
        {
            if (on == mini) return;
            if (on)
            {
                if (full) { full = false; restore(); }
                if (form.WindowState == FormWindowState.Minimized) form.WindowState = FormWindowState.Normal;
                remember();
                var from = form.Bounds;
                form.WindowState = FormWindowState.Normal;
                form.FormBorderStyle = FormBorderStyle.None;
                form.MinimumSize = new Size(1, 1);
                form.Bounds = from;
                SetDwm(form.Handle, DWMWA_WINDOW_CORNER_PREFERENCE, 2);   // esquinas redondeadas (Windows 11)
                form.TopMost = true;
                miniCard = false;
                mini = true;
                animate(miniRect(false), 340, null);
            }
            else
            {
                mini = false; miniCard = false;
                form.TopMost = false;
                animate(normal, 300, () =>
                {
                    SetDwm(form.Handle, DWMWA_WINDOW_CORNER_PREFERENCE, 0);
                    form.FormBorderStyle = FormBorderStyle.Sizable;
                    form.MinimumSize = new Size(420, 480);
                    form.Bounds = normal;
                    if (normalState == FormWindowState.Maximized) form.WindowState = FormWindowState.Maximized;
                    form.Activate();
                });
            }
        };
        // el botón de minimizar (o el clic en la barra de tareas) se convierte en el mini reproductor, si así se eligió
        form.OnMinimize = () =>
        {
            if (!minToMini || mini || full || coreRef == null) return false;
            send("win:mini-on");
            setMini(true);
            return true;
        };
        bool quitting = false, toTray = true, trayTipShown = false;
        NotifyIcon tray = null;
        form.FormClosing += (s, e) =>
        {
            // la ✕ (o Alt+F4) esconde en la bandeja; "Salir", actualizar o apagar Windows cierran de verdad
            if (!quitting && toTray && e.CloseReason == CloseReason.UserClosing && tray != null)
            {
                e.Cancel = true;
                form.Hide();
                if (!trayTipShown)
                {
                    trayTipShown = true;
                    tray.ShowBalloonTip(4000, "Petalwave sigue sonando acá", "Está en la bandeja (al lado del reloj). Clic en la flor para abrirlo, o clic derecho → Salir para cerrarlo.", ToolTipIcon.None);
                }
                return;
            }
            if (mini || full) SaveBounds(normal, normalState == FormWindowState.Maximized, data);
            else SaveBounds(form.WindowState == FormWindowState.Normal ? form.Bounds : form.RestoreBounds, form.WindowState == FormWindowState.Maximized, data);
        };

        // ---- ícono en la bandeja: controles rápidos y notificaciones ----
        tray = new NotifyIcon { Icon = form.Icon, Text = "Petalwave", Visible = true };
        var menu = new ContextMenuStrip();
        EventHandler show = (s, e) =>
        {
            form.Show();
            if (form.WindowState == FormWindowState.Minimized) form.WindowState = FormWindowState.Normal;
            form.Activate(); form.BringToFront();
        };
        // otra copia de petalwave.exe pidió mostrar la ventana
        var waiter = new Thread(() => { while (true) { Launcher.ShowSignal.WaitOne(); try { form.BeginInvoke(show, form, EventArgs.Empty); } catch { return; } } }) { IsBackground = true };
        waiter.Start();
        menu.Items.Add("Mostrar petalwave", null, show);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Play / pausa", null, (s, e) => send("cmd:toggle"));
        menu.Items.Add("Siguiente", null, (s, e) => send("cmd:next"));
        menu.Items.Add("Anterior", null, (s, e) => send("cmd:prev"));
        menu.Items.Add("Mini reproductor", null, (s, e) => send("cmd:mini"));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Salir", null, (s, e) => { quitting = true; form.Close(); });
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += show;
        // un clic en la flor también abre (lo más natural cuando está escondido en la bandeja)
        tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) show(s, e); };
        tray.BalloonTipClicked += show;
        form.FormClosed += (s, e) => { tray.Visible = false; tray.Dispose(); };

        form.Shown += async (s, e) =>
        {
            try
            {
                var opts = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --enable-features=HardwareMediaKeyHandling");
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "webview"), opts);
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2;
                coreRef = core;
                AudioName.Start();   // en el mezclador de volumen de Windows: "Petalwave" con su logo (no "Microsoft Edge WebView2")
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;

                core.DocumentTitleChanged += (a, b) =>
                {
                    var t = core.DocumentTitle;
                    form.Text = string.IsNullOrEmpty(t) || t.StartsWith("http") ? Launcher.Title : t;
                };
                // links a otras páginas → navegador del sistema
                core.NewWindowRequested += (a, b) => { b.Handled = true; OpenExternal(b.Uri); };
                core.NavigationStarting += (a, b) =>
                {
                    // solo la propia interfaz (con la barra: "http://127.0.0.1:37370" no cuenta como propia)
                    if (!(b.Uri.Equals(url, StringComparison.OrdinalIgnoreCase) || b.Uri.StartsWith(url + "/", StringComparison.OrdinalIgnoreCase)) && !b.Uri.StartsWith("about:"))
                    {
                        b.Cancel = true;
                        OpenExternal(b.Uri);
                    }
                };
                // la interfaz avisa el color de la canción para teñir la barra de título
                core.WebMessageReceived += (a, b) =>
                {
                    try
                    {
                        // solo se aceptan mensajes de la interfaz de Petalwave
                        if (!(b.Source ?? "").StartsWith(url + "/", StringComparison.OrdinalIgnoreCase)) return;
                        var m = b.TryGetWebMessageAsString();
                        if (m == null) return;
                        if (m.StartsWith("caption:#") && m.Length == 15)
                            SetCaption(form, ColorTranslator.FromHtml(m.Substring(8)));
                        else if (m.StartsWith("pick:"))
                        {
                            // pick:<id>:<título>  →  picked:<id>:<ruta o vacío>
                            var rest = m.Substring(5); int i = rest.IndexOf(':');
                            var id = i < 0 ? rest : rest.Substring(0, i);
                            var title = i < 0 ? "" : rest.Substring(i + 1);
                            form.BeginInvoke((Action)(() => send("picked:" + id + ":" + PickFolder(form, title))));
                        }
                        else if (m == "login") form.BeginInvoke((Action)(() => ShowLogin(form, env, send)));
                        else if (m == "tiktok" || m == "tiktok:logout") form.BeginInvoke((Action)(() => ShowTikTok(form, data, send, m == "tiktok:logout")));
                        // la interfaz pide cerrar (p. ej. para instalar una actualización): cierre normal
                        else if (m == "quit") form.BeginInvoke((Action)(() => { quitting = true; form.Close(); }));
                        else if (m == "tray:1" || m == "tray:0") toTray = m == "tray:1";
                        else if (m == "mini:1" || m == "mini:0") setMini(m == "mini:1");
                        else if (m == "mini:grow" && mini && !miniCard) { miniCard = true; animate(miniRect(true), 220, null); }
                        else if (m == "mini:shrink" && mini && miniCard) { miniCard = false; animate(miniRect(false), 240, null); }
                        else if (m.StartsWith("mini:pos:"))
                        {
                            var p = m.Substring(9);
                            if (Array.IndexOf(new[] { "top", "top-left", "top-right", "bottom", "bottom-left", "bottom-right", "free" }, p) >= 0)
                            {
                                miniPos = p;
                                if (mini) animate(miniRect(miniCard), 280, null);
                            }
                        }
                        else if (m == "minmode:mini" || m == "minmode:bar") minToMini = m == "minmode:mini";
                        else if (m == "mini:drag" && mini)
                        {
                            // arrastrar la pastilla: Windows la mueve; al soltar queda "donde la dejaste"
                            form.BeginInvoke((Action)(() =>
                            {
                                bool up = growsUp();
                                anim.Stop();
                                var before = form.Location;
                                ReleaseCapture();
                                SendMessage(form.Handle, 0xA1, (IntPtr)2, IntPtr.Zero);   // WM_NCLBUTTONDOWN + HTCAPTION
                                var nb = form.Bounds;
                                // un clic (o el primero de un doble clic) sin mover no cambia el lugar elegido
                                if (Math.Abs(nb.X - before.X) < S(4) && Math.Abs(nb.Y - before.Y) < S(4)) return;
                                miniFree = new Point(nb.X, miniCard && up ? nb.Bottom - S(62) : nb.Y);
                                miniPos = "free";
                                try { File.WriteAllText(miniFile, miniFree.X + " " + miniFree.Y); } catch { }
                                send("win:minipos:free");
                                animate(miniRect(miniCard), 200, null);
                            }));
                        }
                        else if (m == "full:1" || m == "full:0") setFull(m == "full:1");
                        else if (m.StartsWith("notify:") && !form.ContainsFocus)
                        {
                            var parts = m.Substring(7).Split('\n');
                            var t = parts[0].Length > 60 ? parts[0].Substring(0, 60) + "…" : parts[0];
                            tray.ShowBalloonTip(3500, t, parts.Length > 1 && parts[1].Length > 0 ? parts[1] : "Petalwave", ToolTipIcon.None);
                        }
                    }
                    catch { }
                };
                // primero la animación (sin esperar al servidor), después la app, que arranca desde el último cuadro
                var intro = IntroHtml(data);
                var clock = Stopwatch.StartNew();
                if (intro != null) core.NavigateToString(intro);
                await Task.Run(() => serverReady.WaitOne());
                if (!serverOk()) { form.Close(); return; }
                if (intro != null) { var left = 1750 - (int)clock.ElapsedMilliseconds; if (left > 0) await Task.Delay(left); }
                web.Source = new Uri(url + (intro != null ? "/?intro=done" : ""));
            }
            catch (Exception ex)
            {
                Launcher.Trace("ERROR WebView2 " + ex);
                MessageBox.Show("No se pudo crear la ventana:\n" + ex.Message, Launcher.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                form.Close();
            }
        };
        Application.Run(form);
    }
}

// ================= respaldo: navegador en modo app =================
static class BrowserFallback
{
    static string Find(params string[] paths) { foreach (var p in paths) if (File.Exists(p)) return p; return null; }

    public static void Run(string url, string data)
    {
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string pf64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string lad = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string browser = Find(
            Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf64, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf64, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
            Path.Combine(lad, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
            Path.Combine(pf64, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(lad, @"Google\Chrome\Application\chrome.exe"));
        if (browser == null)
        {
            Process.Start(url);
            MessageBox.Show("petalwave está abierto en tu navegador.\nApretá Aceptar para cerrarlo.", Launcher.Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        string profile = Path.Combine(data, "ventana-" + Path.GetFileNameWithoutExtension(browser));
        var ui = Process.Start(new ProcessStartInfo(browser,
            "--app=" + url + " --user-data-dir=\"" + profile + "\" --window-size=1400,900 --no-first-run --no-default-browser-check")
        { UseShellExecute = false });
        ui.WaitForExit();
        Thread.Sleep(1500);
        while (ProfileRunning(profile)) Thread.Sleep(1000);
    }

    static bool ProfileRunning(string profile)
    {
        try
        {
            using (var s = new System.Management.ManagementObjectSearcher(
                "SELECT CommandLine FROM Win32_Process WHERE Name='brave.exe' OR Name='chrome.exe' OR Name='msedge.exe'"))
            {
                foreach (System.Management.ManagementObject o in s.Get())
                {
                    var cl = o["CommandLine"] as string;
                    if (cl != null && cl.IndexOf(profile, StringComparison.OrdinalIgnoreCase) >= 0) return true;
                }
            }
        }
        catch { }
        return false;
    }
}


// ---------- nombre en el mezclador de volumen de Windows ----------
// El sonido sale de un proceso de WebView2 (msedgewebview2.exe), así que Windows lo mostraba como "Microsoft Edge WebView2".
// Cada pocos segundos se buscan las fuentes de sonido de los procesos que cuelgan de este programa y se les pone
// nombre e ícono propios (IAudioSessionControl::SetDisplayName / SetIconPath). Solo toca las de Petalwave.
static class AudioName
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice d); }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 { int N1(); int N2(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e); }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }
    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 {
        [PreserveSig] int GetState(out int s);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string n);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string n, ref Guid ctx);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string p);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string p, ref Guid ctx);
        [PreserveSig] int GetGroupingParam(out Guid g);
        [PreserveSig] int SetGroupingParam(ref Guid g, ref Guid ctx);
        int N1(); int N2();
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
    }
    // procesos y sus padres (para saber si un proceso cuelga de este programa)
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PROCESSENTRY32 { public int dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public int th32ModuleID, cntThreads, th32ParentProcessID, pcPriClassBase, dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile; }
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(int flags, int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PROCESSENTRY32 e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PROCESSENTRY32 e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    static System.Threading.Timer timer;
    static readonly HashSet<string> done = new HashSet<string>();
    static string icon;

    public static void Start()
    {
        if (timer != null) return;
        icon = Application.ExecutablePath + ",0";
        timer = new System.Threading.Timer(_ => { try { Tick(); } catch { } }, null, 2000, 5000);
    }

    static Dictionary<int, int> Parents()
    {
        var m = new Dictionary<int, int>();
        IntPtr h = CreateToolhelp32Snapshot(2, 0);
        if (h == IntPtr.Zero || h == new IntPtr(-1)) return m;
        try
        {
            var e = new PROCESSENTRY32 { dwSize = Marshal.SizeOf(typeof(PROCESSENTRY32)) };
            if (Process32FirstW(h, ref e)) do { m[e.th32ProcessID] = e.th32ParentProcessID; } while (Process32NextW(h, ref e));
        }
        finally { CloseHandle(h); }
        return m;
    }

    static void Tick()
    {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDeviceCollection col;
        if (en.EnumAudioEndpoints(0, 1, out col) != 0) return;   // todas las salidas activas (parlantes, auriculares…)
        int me = Process.GetCurrentProcess().Id;
        Dictionary<int, int> parents = null;
        int nd; col.GetCount(out nd);
        for (int d = 0; d < nd; d++)
        {
            IMMDevice dev; if (col.Item(d, out dev) != 0) continue;
            var iid = typeof(IAudioSessionManager2).GUID; object o;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
            IAudioSessionEnumerator se; if (((IAudioSessionManager2)o).GetSessionEnumerator(out se) != 0) continue;
            int n; se.GetCount(out n);
            for (int i = 0; i < n; i++)
            {
                IAudioSessionControl2 c; if (se.GetSession(i, out c) != 0) continue;
                string inst; c.GetSessionInstanceIdentifier(out inst);
                if (inst == null || done.Contains(d + "|" + inst)) continue;
                uint pid; c.GetProcessId(out pid);
                if (pid == 0) continue;
                if (parents == null) parents = Parents();
                bool ours = false;
                int p = (int)pid;
                for (int k = 0; k < 10 && p > 4; k++) { if (p == me) { ours = true; break; } int up; if (!parents.TryGetValue(p, out up)) break; p = up; }
                if (!ours) { done.Add(d + "|" + inst); continue; }
                var g = Guid.Empty;
                if (c.SetDisplayName(Launcher.Title, ref g) == 0) { c.SetIconPath(icon, ref g); done.Add(d + "|" + inst); }
            }
        }
    }
}
