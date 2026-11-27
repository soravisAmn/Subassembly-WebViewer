// ตัวจำลอง Autodesk.Civil.Runtime: CorridorState, parameter, point / link / shape

using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using Autodesk.AutoCAD.DatabaseServices;
using SA.Shim;

namespace Autodesk.Civil.Runtime
{
    // ตรงกับ Civil 3D API Reference: Autodesk.Civil.Runtime.CorridorErrorLevel / CorridorError (AeccDbMgd.dll)
    public enum CorridorErrorLevel { None = 0, Informational = 1, AsWarning = 2, Severe = 3 }

    public enum CorridorError
    {
        None = 0,
        Success = -2147221504,
        Failure = -2147221503,
        CouldNotSolveInLayoutMode = -2147221502,
        ParameterNotFound = -2147221501,
        LogicalNameNotFound = -2147221500,
        NoSideslopeIntersectFound = -2147221499,
        NoSubgradeIntersectFound = -2147221498,
        ScriptModuleNotFound = -2147221497,
        ScriptMacroNotFound = -2147221496,
        CorridorStateNotFound = -2147221495,
        ScriptPossibleSyntaxError = -2147221494,
        StopProcessingGroup = -2147221493,
        StopProcessingAssembly = -2147221492,
        StopProcessingRegion = -2147221491,
        StopProcessingBaseline = -2147221490,
        StopProcessingCorridor = -2147221489,
        ElevationAtStationNotFound = -2147221488,
        ScriptModulePathUpdated = -2147221487,
        CorridorOutOfDate = -2147221486,
        ValueShouldNotBeLessThanOrEqualToZero = -2147221485,
        ValueShouldNotBeLessThanZero = -2147221484,
        ValueShouldNotBeZero = -2147221483,
        ValueInABadPosition = -2147221482,
        ValueTooSmall = -2147221481,
        ValueTooLarge = -2147221480,
        NoLinkIntersectFound = -2147221479,
        NoMarkedPointFound = -2147221478,
        ValueShouldNotBeOdd = -2147221477,
        InvalidArraySpecifiedForLinkDefinition = -2147221476,
        InvalidArraySpecifiedForLinkDefinitionFormat = -2147221475,
        InvalidArraySpecifiedForShapeDefinition = -2147221474,
        InvalidArraySpecifiedForShapeDefinitionFormat = -2147221473,
        InvalidCorridorStateObjectId = -2147221472,
        InvalidSubassemblyCOMClassId = -2147221471,
        StopProcessingConditional = -2147221469,
        ReprocessSubassembly = -2147221468,
        ReprocessAssembly = -2147221467,
        ReprocessRegion = -2147221466,
        ReprocessBaseline = -2147221465
    }

    // ---------------- parameters ----------------

    public class Param<T>
    {
        internal Param(string key, T value) { Key = key; Value = value; DefaultValue = value; }
        public string Key { get; }
        public string Name => Key;
        public T Value { get; set; }
        public T DefaultValue { get; internal set; }
        public string DisplayName { get; set; }
        public string Description { get; set; }
    }

    public class ParamLong : Param<long> { internal ParamLong(string k, long v) : base(k, v) { } }
    public class ParamDouble : Param<double> { internal ParamDouble(string k, double v) : base(k, v) { } }
    public class ParamString : Param<string> { internal ParamString(string k, string v) : base(k, v) { } }
    public class ParamBool : Param<bool> { internal ParamBool(string k, bool v) : base(k, v) { } }

    public abstract class ParamCollection<TParam, T> : IEnumerable<TParam> where TParam : Param<T>
    {
        protected readonly List<TParam> Items = new List<TParam>();
        protected abstract TParam Create(string key, T value);

        public int Count => Items.Count;
        public TParam this[int index] => Items[index];
        public bool Contains(string key) => Find(key) != null;

        public TParam Add(string key, T value)
        {
            var p = Find(key);
            if (p != null) { p.Value = value; return p; }
            p = Create(key, value);
            Items.Add(p);
            return p;
        }

        public T Value(string key)
        {
            var p = Find(key);
            if (p == null) throw new ArgumentException($"parameter '{key}' not found");
            return p.Value;
        }

        public bool TryGetValue(string key, out T value)
        {
            var p = Find(key);
            value = p == null ? default : p.Value;
            return p != null;
        }

        internal TParam Find(string key) => Items.FirstOrDefault(i => string.Equals(i.Key, key, StringComparison.OrdinalIgnoreCase));
        internal IReadOnlyList<TParam> All => Items;

        public IEnumerator<TParam> GetEnumerator() => Items.GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => Items.GetEnumerator();
    }

    public class ParamLongCollection : ParamCollection<ParamLong, long> { protected override ParamLong Create(string k, long v) => new ParamLong(k, v); }
    public class ParamDoubleCollection : ParamCollection<ParamDouble, double> { protected override ParamDouble Create(string k, double v) => new ParamDouble(k, v); }
    public class ParamStringCollection : ParamCollection<ParamString, string> { protected override ParamString Create(string k, string v) => new ParamString(k, v); }
    public class ParamBoolCollection : ParamCollection<ParamBool, bool> { protected override ParamBool Create(string k, bool v) => new ParamBool(k, v); }

    // target (surface / alignment / profile) -> ObjectId
    public class ParamObjectIdCollection
    {
        private readonly Dictionary<string, ObjectId> _map = new Dictionary<string, ObjectId>(StringComparer.OrdinalIgnoreCase);
        private readonly string _kind;
        internal ParamObjectIdCollection(string kind) { _kind = kind; }

        public int Count => _map.Count;
        public bool Contains(string key) => _map.ContainsKey(key);

        public ObjectId Value(string key)
        {
            if (!_map.TryGetValue(key, out var id))
                throw new ArgumentException($"{_kind} target '{key}' is not assigned");
            return id;
        }

        public void Add(string key, ObjectId id) => _map[key] = id;
        internal void Set(string key, ObjectId id) => _map[key] = id;
    }

    public class ParamSurfaceCollection : ParamObjectIdCollection { internal ParamSurfaceCollection() : base("surface") { } }
    public class ParamAlignmentCollection : ParamObjectIdCollection { internal ParamAlignmentCollection() : base("alignment") { } }
    public class ParamProfileCollection : ParamObjectIdCollection { internal ParamProfileCollection() : base("profile") { } }

    // ---------------- codes / points / links / shapes ----------------

    public class CodeCollection : IEnumerable<string>
    {
        private readonly List<string> _codes = new List<string>();
        public int Count => _codes.Count;
        public string this[int index] => _codes[index];
        public bool Contains(string code) => _codes.Contains(code);
        public void Add(string code) { if (!string.IsNullOrEmpty(code) && !_codes.Contains(code)) _codes.Add(code); }
        public bool TryAdd(string code)
        {
            if (string.IsNullOrEmpty(code) || _codes.Contains(code)) return false;
            _codes.Add(code); return true;
        }
        public void Remove(string code) => _codes.Remove(code);
        public void Clear() => _codes.Clear();
        public IEnumerator<string> GetEnumerator() => _codes.GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => _codes.GetEnumerator();
    }

    public class Point
    {
        // The real API hands out managed wrappers: the Point read back from Link.Points is not the same object as the one
        // Points.Add returned (found in Civil 3D 2027: ReferenceEquals on them never matched). The simulator does the same,
        // so code that compares points by reference fails here too. Same point = same Index / coordinates.
        internal sealed class Data
        {
            public int Index;
            public double Offset, Elevation;
            public readonly CodeCollection Codes = new CodeCollection();
        }
        internal readonly Data D;
        internal Point(int index, double offset, double elevation) { D = new Data { Index = index, Offset = offset, Elevation = elevation }; }
        internal Point(Data d) { D = d; }
        public int Index => D.Index;
        public double Offset { get => D.Offset; set => D.Offset = value; }        // เทียบ origin ของ subassembly
        public double Elevation { get => D.Elevation; set => D.Elevation = value; }   // เทียบ origin ของ subassembly
        public CodeCollection Codes => D.Codes;
    }

    public class Link
    {
        internal Link(int index, Point[] points) { Index = index; Points = new PointCollection(points); }
        public int Index { get; }
        // Real API: Link.Points is a PointCollection (Count + indexer). There is no Link.StartPoint / EndPoint.
        public PointCollection Points { get; }
        public CodeCollection Codes { get; } = new CodeCollection();
    }

    public class Shape
    {
        internal Shape(int index, Link[] links) { Index = index; Links = links; }
        public int Index { get; }
        public Link[] Links { get; }
        public CodeCollection Codes { get; } = new CodeCollection();
    }

    public class PointCollection : IEnumerable<Point>
    {
        private readonly List<Point> _items = new List<Point>();
        private readonly bool _readOnly;
        public int Count => _items.Count;
        // The points of a link come back as new wrappers on every read (see Point)
        public Point this[int index] => _readOnly ? new Point(_items[index].D) : _items[index];

        internal PointCollection() { }
        // The points of one link (read-only in the simulator)
        internal PointCollection(IEnumerable<Point> points) { _items.AddRange(points); _readOnly = true; }

        public Point Add(double offset, double elevation, string code)
        {
            if (_readOnly)
                throw new NotSupportedException("Link.Points.Add: the simulator does not support adding points to a link that exists already");
            if (double.IsNaN(offset) || double.IsNaN(elevation) || double.IsInfinity(offset) || double.IsInfinity(elevation))
                throw new ArgumentException($"Points.Add: invalid coordinates ({offset}, {elevation})");
            var p = new Point(_items.Count, offset, elevation);
            p.Codes.Add(code);
            _items.Add(p);
            CallSites.Record(p);
            return p;
        }

        public IEnumerator<Point> GetEnumerator() => (_readOnly ? _items.Select(p => new Point(p.D)) : _items).GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
    }

    public class LinkCollection : IEnumerable<Link>
    {
        private readonly List<Link> _items = new List<Link>();
        public int Count => _items.Count;
        public Link this[int index] => _items[index];

        public Link Add(Point[] points, string code)
        {
            if (points == null || points.Length < 2 || points.Any(p => p == null))
                throw new ArgumentException("Links.Add: needs at least 2 points, none of them null");
            var l = new Link(_items.Count, points.ToArray());
            l.Codes.Add(code);
            _items.Add(l);
            CallSites.Record(l);
            return l;
        }

        public IEnumerator<Link> GetEnumerator() => _items.GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => _items.GetEnumerator();
    }

    public class ShapeCollection : IEnumerable<Shape>
    {
        private readonly List<Shape> _items = new List<Shape>();
        public int Count => _items.Count;
        public Shape this[int index] => _items[index];

        public Shape Add(Link[] links, string code)
        {
            if (links == null || links.Length < 1 || links.Any(l => l == null))
                throw new ArgumentException("Shapes.Add: needs at least 1 link, none of them null");
            var s = new Shape(_items.Count, links.ToArray());
            s.Codes.Add(code);
            _items.Add(s);
            CallSites.Record(s);
            return s;
        }

        public IEnumerator<Shape> GetEnumerator() => _items.GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => _items.GetEnumerator();
    }

    // ---------------- station / offset / elevation ----------------

    public interface IPoint
    {
        double Station { get; }
        double Offset { get; }
        double Elevation { get; }
    }

    public class PointInMem : IPoint
    {
        public double Station { get; set; }
        public double Offset { get; set; }
        public double Elevation { get; set; }
    }

    public class SampledSectionLink
    {
        public double StartPointOffset { get; internal set; }
        public double StartPointElevation { get; internal set; }
        public double EndPointOffset { get; internal set; }
        public double EndPointElevation { get; internal set; }
    }

    public class SampledSectionLinkCollection : IEnumerable<SampledSectionLink>
    {
        internal readonly List<SampledSectionLink> Items = new List<SampledSectionLink>();
        public int Count => Items.Count;
        public SampledSectionLink this[int index] => Items[index];
        public IEnumerator<SampledSectionLink> GetEnumerator() => Items.GetEnumerator();
        IEnumerator IEnumerable.GetEnumerator() => Items.GetEnumerator();
    }

    // ---------------- CorridorState ----------------

    public class CorridorState
    {
        // originOffset / originElevation = ตำแหน่งจริงของ origin ของ subassembly ตัวนี้
        public CorridorState(SimWorld world, double originOffset, double originElevation)
        {
            World = world;
            Mode = world.LayoutMode ? CorridorMode.Layout : CorridorMode.Corridor;
            CurrentStation = world.Station;
            CurrentOffset = originOffset;
            CurrentElevation = originElevation;
        }

        public SimWorld World { get; }

        public ParamLongCollection ParamsLong { get; } = new ParamLongCollection();
        public ParamDoubleCollection ParamsDouble { get; } = new ParamDoubleCollection();
        public ParamStringCollection ParamsString { get; } = new ParamStringCollection();
        public ParamBoolCollection ParamsBool { get; } = new ParamBoolCollection();
        public ParamSurfaceCollection ParamsSurface { get; } = new ParamSurfaceCollection();
        public ParamAlignmentCollection ParamsAlignment { get; } = new ParamAlignmentCollection();
        public ParamProfileCollection ParamsProfile { get; } = new ParamProfileCollection();

        // output parameters (เก็บแยก แต่ใช้ชนิดเดียวกัน)
        public ParamLongCollection ParamsLongOutput { get; } = new ParamLongCollection();
        public ParamDoubleCollection ParamsDoubleOutput { get; } = new ParamDoubleCollection();

        public PointCollection Points { get; } = new PointCollection();
        public LinkCollection Links { get; } = new LinkCollection();
        public ShapeCollection Shapes { get; } = new ShapeCollection();

        public CorridorMode Mode { get; set; }

        public double CurrentStation { get; set; }
        public double CurrentOffset { get; set; }
        public double CurrentElevation { get; set; }
        public ObjectId CurrentAlignmentId { get; set; } = SimWorld.AlignmentId;
        public ObjectId CurrentBaselineId { get; set; } = SimWorld.AlignmentId;
        public ObjectId CurrentProfileId { get; set; } = SimWorld.ProfileId;
        public bool CurrentAlignmentIsOffsetAlignment { get; set; }

        // ตาม API Reference:
        //   CurrentAssemblyOffset/Elevation    = ตำแหน่ง assembly เทียบ baseline alignment / profile
        //   CurrentSubassemblyOffset/Elevation = ตำแหน่งจุดเกาะของ subassembly เทียบ origin ของ assembly
        public double CurrentAssemblyOffset { get; set; }
        public double CurrentAssemblyElevation { get; set; }
        public double CurrentSubassemblyOffset { get; set; }
        public double CurrentSubassemblyElevation { get; set; }
        public bool CurrentAssemblyOffsetIsFixed { get; set; }
        public double CurrentAssemblyFixedOffset { get; set; }
        public double CurrentAssemblyFixedElevation { get; set; }
        public bool CurrentSubassemblyIsReversed { get; set; }

        public List<SimIssue> Issues { get; } = new List<SimIssue>();

        public void RecordError(CorridorError error, CorridorErrorLevel level, string message, string source, bool notify)
        {
            Issues.Add(new SimIssue { Error = error.ToString(), Level = level.ToString(), Message = message, Source = source });
        }

        // ลากเส้นจาก start ไปทางขวา/ซ้ายด้วย slope จนชน surface (พิกัด absolute)
        public IPoint IntersectSurface(ObjectId surfaceId, ObjectId alignmentId, IPoint start, bool lookRight, double slope)
        {
            CheckSurface(surfaceId);
            var hit = World.Intersect(start.Offset, start.Elevation, lookRight ? 1.0 : -1.0, slope);
            if (hit == null)
                throw new InvalidOperationException("IntersectSurface: the slope line does not meet the surface within the surface line");
            return new PointInMem { Station = start.Station, Offset = hit.Value.O, Elevation = hit.Value.E };
        }

        // ผิว surface ระหว่าง p1 ถึง p2 เป็น link ย่อย (พิกัด absolute)
        public SampledSectionLinkCollection SampleSection(ObjectId surfaceId, ObjectId alignmentId, IPoint p1, IPoint p2)
        {
            CheckSurface(surfaceId);
            double a = Math.Min(p1.Offset, p2.Offset), b = Math.Max(p1.Offset, p2.Offset);
            var s = World.SurfaceAbs();
            var xs = new List<double> { a };
            xs.AddRange(s.Where(p => p.O > a + 1e-9 && p.O < b - 1e-9).Select(p => p.O));
            xs.Add(b);

            var col = new SampledSectionLinkCollection();
            for (int i = 0; i < xs.Count - 1; i++)
            {
                col.Items.Add(new SampledSectionLink
                {
                    StartPointOffset = xs[i],
                    StartPointElevation = World.ElevationAtOffset(xs[i]),
                    EndPointOffset = xs[i + 1],
                    EndPointElevation = World.ElevationAtOffset(xs[i + 1])
                });
            }
            return col;
        }

        private void CheckSurface(ObjectId id)
        {
            if (id != SimWorld.SurfaceId)
                throw new ArgumentException($"simulator: ObjectId {id} is not a surface of the web app");
        }
    }
}
