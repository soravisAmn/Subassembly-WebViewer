// โค้ดเริ่มต้นของไฟล์ .cs ที่สร้างจากปุ่ม "+ ไฟล์ใหม่" ในเว็บ
// โครงเดียวกับไฟล์ที่ build ลง Civil 3D: public class + 4 เมธอดที่ .atc เรียก

using System.Text;

public static class SubassemblyTemplate
{
    public static string Create(string fileName)
    {
        string cls = ClassName(fileName);
        return Body.Replace("__CLASS__", cls).Replace("__FILE__", fileName).Replace("\r\n", "\n").Replace("\n", "\r\n");
    }

    // ชื่อไฟล์ -> ชื่อ class ที่ถูกต้องใน C# (เช่น "rock-pitching 2" -> "RockPitching2")
    private static string ClassName(string name)
    {
        var sb = new StringBuilder();
        bool upper = true;
        foreach (char c in name)
        {
            if (char.IsLetterOrDigit(c) && c < 128)
            {
                sb.Append(upper ? char.ToUpperInvariant(c) : c);
                upper = false;
            }
            else upper = true;
        }
        if (sb.Length == 0 || char.IsDigit(sb[0])) sb.Insert(0, "Subassembly");
        return sb.ToString();
    }

    private const string Body = """
// __FILE__.cs: subassembly made from the web viewer
//
// Section (Side = Right):
//
//   P1 (origin)   Width    P2
//    o======================o            <- Top
//                            \
//                             \  fill slope 1:FillSlope (or cut slope 1:CutSlope going up)
//                              o P3      <- Daylight (meets the Target Surface)
//
// Edit the code in the web app and the picture is drawn again · Console.WriteLine(...) shows in the Log palette of the web app

using System;
using Autodesk.Civil;
using Autodesk.Civil.ApplicationServices;
using Autodesk.Civil.Runtime;
using ObjectId = Autodesk.AutoCAD.DatabaseServices.ObjectId;

namespace TestSubassembly
{
    public class __CLASS__
    {
        private const string SurfaceTarget = "TargetSurface";

        private const string SideParam = "Side";
        private const string WidthParam = "Width";
        private const string FillSlopeParam = "FillSlope";
        private const string CutSlopeParam = "CutSlope";

        private const int Left = 1;               // Side: 0 = Right, 1 = Left
        private const double LayoutSlopeLength = 3.0;

        // ------------------------------------------------------------------
        // Civil 3D calls these 4 methods through the .atc (they must be public, with no parameters)

        public void GetLogicalNames()
        {
            CorridorState corridorState = null;
            try
            {
                corridorState = CivilApplication.ActiveDocument.CorridorState;
                ParamLong param = corridorState.ParamsLong.Add(SurfaceTarget, (int)ParamLogicalNameType.Surface);
                param.DisplayName = "Target Surface";
            }
            catch (Exception e)
            {
                RecordError(corridorState, e);
            }
        }

        public void GetInputParameters()
        {
            CorridorState corridorState = null;
            try
            {
                corridorState = CivilApplication.ActiveDocument.CorridorState;
                corridorState.ParamsLong.Add(SideParam, 0);
                corridorState.ParamsDouble.Add(WidthParam, 4.0);       // crest width (m)
                corridorState.ParamsDouble.Add(FillSlopeParam, 2.0);   // fill slope 1:2 (vertical:horizontal)
                corridorState.ParamsDouble.Add(CutSlopeParam, 1.5);    // cut slope 1:1.5
            }
            catch (Exception e)
            {
                RecordError(corridorState, e);
            }
        }

        public void GetOutputParameters()
        {
            // no output parameters
        }

        public void Draw()
        {
            CorridorState corridorState = null;
            try
            {
                corridorState = CivilApplication.ActiveDocument.CorridorState;
                DrawImplement(corridorState);
            }
            catch (Exception e)
            {
                RecordError(corridorState, e);
            }
        }

        // ------------------------------------------------------------------

        private void DrawImplement(CorridorState cs)
        {
            double flip = cs.ParamsLong.Value(SideParam) == Left ? -1.0 : 1.0;
            double width = cs.ParamsDouble.Value(WidthParam);
            double fillSlope = cs.ParamsDouble.Value(FillSlopeParam);
            double cutSlope = cs.ParamsDouble.Value(CutSlopeParam);

            // Points.Add takes values from origin: offset (right +), elevation (up +)
            Point p1 = cs.Points.Add(0.0, 0.0, "CrestIn");
            Point p2 = cs.Points.Add(flip * width, 0.0, "CrestOut");
            Link top = cs.Links.Add(new[] { p1, p2 }, "Top");
            top.Codes.TryAdd("Datum");

            // Layout mode or no surface assigned -> draw a fixed-length fill slope so the shape shows
            ObjectId surfaceId = ObjectId.Null;
            if (cs.Mode != CorridorMode.Layout)
            {
                try { surfaceId = cs.ParamsSurface.Value(SurfaceTarget); }
                catch { }
            }
            if (surfaceId.IsNull)
            {
                Point end = cs.Points.Add(flip * (width + LayoutSlopeLength * fillSlope), -LayoutSlopeLength, "Daylight");
                cs.Links.Add(new[] { p2, end }, "Daylight");
                return;
            }

            // find the daylight: try the fill slope down to the surface first; if it does not meet it (P2 is below the surface), use the cut slope going up instead
            // IntersectSurface uses real (absolute) coordinates, so add / subtract CurrentOffset, CurrentElevation
            var start = new PointInMem
            {
                Station = cs.CurrentStation,
                Offset = cs.CurrentOffset + flip * width,
                Elevation = cs.CurrentElevation
            };
            bool lookRight = flip > 0;
            IPoint hit;
            string kind;
            try
            {
                hit = cs.IntersectSurface(surfaceId, cs.CurrentAlignmentId, start, lookRight, -1.0 / fillSlope);
                kind = "fill";
            }
            catch
            {
                hit = cs.IntersectSurface(surfaceId, cs.CurrentAlignmentId, start, lookRight, 1.0 / cutSlope);
                kind = "cut";
            }

            Point p3 = cs.Points.Add(hit.Offset - cs.CurrentOffset, hit.Elevation - cs.CurrentElevation, "Daylight");
            Link slope = cs.Links.Add(new[] { p2, p3 }, "Daylight");
            slope.Codes.TryAdd("Top");
            slope.Codes.TryAdd("Datum");

            Console.WriteLine($"{kind}: daylight at offset {p3.Offset:0.000}, elev {p3.Elevation:0.000}");
        }

        // ------------------------------------------------------------------

        private static void RecordError(CorridorState corridorState, Exception e)
        {
            if (corridorState == null)
                return;
            corridorState.RecordError(CorridorError.Failure, CorridorErrorLevel.Severe, e.Message, nameof(__CLASS__), true);
        }
    }
}
""";
}
