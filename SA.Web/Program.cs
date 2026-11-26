// SA Drawing Studio, the host the user runs: dotnet watch --project SA.Web (run-viewer.bat), then http://localhost:5050.
// Everything else is in SA.Server (endpoints, MCP, AI, UI files) and SA.Engine (docs/architecture.md from round 12 M4).
// Settings: appsettings.json (SubassemblyFolder, ProjectsFolder). Localhost only: Properties/launchSettings.json.

using SA.Hosting;

var builder = WebApplication.CreateBuilder(args);
builder.AddSaStudio();
var app = builder.Build();
app.UseSaStudio();
app.Run();
