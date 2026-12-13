"""3D models of spacecraft → public/models/<name>.glb (Draco, WebP). Once by hand; the result is in git.

NASA 3D Resources (github.com/nasa/NASA-3D-Resources, "free and without copyright"): ISS (D, IGOAL), Hubble (A), James Webb (B),
Voyager (B), Cassini–Huygens (A), Juno (A), Rosetta; loaded once into .cache/models. Tiangong and Orion are built here from their published sizes
(no free models were found). The nucleus of comet 67P: shape from scripts/build-nucleus.py, in km, axes as three.js wants them after export.

Run from the project's folder:  blender -b --factory-startup -P scripts/build-models.py -- [iss hubble webb voyager tiangong cassini juno orion rosetta osiris_rex nucleus bennu]

Every model in metres, in axes the page turns into place (src/view/models.ts). Here in Blender:
  stations: +X the way they fly, +Z away from the Earth, +Y to port (left).
  hubble:   +Z the way it looks.   webb: −Z towards the Sun, −Y the way it looks.   voyager, cassini, juno: +Z the way the dish points.
  rosetta, osiris-rex: −Z the way the cameras look, wings along Y with the cells towards +Z.
  orion: +Z the way the capsule's tip points (away from the Sun while coasting).
Solar wings are nodes of their own: `alpha_*` turn around the truss (Y), in them `beta_<where the cells look: pY, mY, pZ>_*` around
their length (X). `until_<date>`: shown only before that day (Huygens, Philae, the capsule of OSIRIS-REx; `_<hhmm>` UTC may follow).
"""
import math
import os
import sys
import urllib.parse
import urllib.request
from types import SimpleNamespace

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.getcwd()
CACHE, OUT = os.path.join(ROOT, '.cache', 'models'), os.path.join(ROOT, 'public', 'models')
BASE = 'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/'
FILES = {
    'iss-d': 'International Space Station (ISS) (D) (IGOAL)/International Space Station (ISS).glb',
    'hubble-a': 'Hubble Space Telescope (A)/Hubble Space Telescope (A).glb',
    'webb-b': 'James Webb Space Telescope (B)/James Webb Space Telescope (B).glb',
    'voyager-b': 'Voyager Probe (B)/Voyager Probe (B).glb',
    'cassini-a': 'Cassini-Huygens (A)/Cassini-Huygens (A).glb',
    'juno-a': 'Juno (A)/Juno (A).glb',
    'rosetta': 'Rosetta/Rosetta.glb',
    'osiris-rex': 'Origins, Spectral Interpretation, Resource Identification, and Security - Regolith Explorer (OSIRIS-REx)/OSIRIS-REx.glb',
}


def load(name):
    os.makedirs(CACHE, exist_ok=True)
    file = os.path.join(CACHE, name + '.glb')
    if not os.path.exists(file):
        urllib.request.urlretrieve(BASE + urllib.parse.quote(FILES[name]), file)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=file)
    bpy.context.view_layer.update()
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def picture_of(socket, depth=0):
    """The image behind a colour input, through mixing nodes."""
    if depth > 6 or not socket.is_linked:
        return None
    node = socket.links[0].from_node
    if node.type == 'TEX_IMAGE':
        return node.image
    for i in node.inputs:
        if i.type == 'RGBA':
            found = picture_of(i, depth + 1)
            if found:
                return found
    return None


def plain(mat, size):
    """Only colour (picture or plain), metal and roughness: the rest costs more than it shows."""
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    colour, rough, metal, image = (0.8, 0.8, 0.8, 1), 0.6, 0, None
    if bsdf:
        image = picture_of(bsdf.inputs['Base Color'])
        colour = tuple(bsdf.inputs['Base Color'].default_value)
        rough = bsdf.inputs['Roughness'].default_value
    mat.node_tree.nodes.clear()
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out, bsdf = nodes.new('ShaderNodeOutputMaterial'), nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs['Roughness'].default_value = max(0.45, rough)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Base Color'].default_value = colour
    if image:
        if max(image.size) > size(image):
            f = size(image) / max(image.size)
            image.scale(max(1, int(image.size[0] * f)), max(1, int(image.size[1] * f)))
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        alpha = np.empty(len(image.pixels), np.float32)
        image.pixels.foreach_get(alpha)
        if image.channels == 4 and (alpha[3::4] < 0.4).mean() > 0.002:
            cut = nodes.new('ShaderNodeMath')  # holes, not glass: exported as a mask
            cut.operation = 'GREATER_THAN'
            cut.inputs[1].default_value = 0.5
            links.new(tex.outputs['Alpha'], cut.inputs[0])
            links.new(cut.outputs[0], bsdf.inputs['Alpha'])


def reduce(o, ratio):
    # The file splits points at every edge of the maps and normals: without welding nothing can be simplified.
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.002)
    b.to_mesh(o.data)
    b.free()
    if ratio >= 1:
        return
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new('less', 'DECIMATE')
    m.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=m.name)


def flatten(o):
    """Joins triangles that lie in one plane (and on one piece of the map): the shape stays."""
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new('flat', 'DECIMATE')
    m.decimate_type, m.angle_limit, m.delimit = 'DISSOLVE', math.radians(2), {'UV', 'MATERIAL', 'SHARP'}
    bpy.ops.object.modifier_apply(modifier=m.name)


def settle(objects, matrix):
    """Everything in world coordinates times matrix; no parents, meshes of their own."""
    for o in objects:
        o.data = o.data.copy()
    worlds = {o: o.matrix_world.copy() for o in objects}
    for o in objects:
        o.parent = None
    for o in objects:
        m = matrix @ worlds[o]
        o.data.transform(m)
        if m.determinant() < 0:
            o.data.flip_normals()
        o.matrix_world = Matrix()


def join(objects, name, parent=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    if parent:
        hang(o, parent)
    return o


def node(name, at, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = at
    bpy.context.view_layer.update()
    if parent:
        hang(e, parent)
    return e


def hang(o, parent):
    bpy.context.view_layer.update()
    world = o.matrix_world.copy()
    o.parent = parent
    o.matrix_parent_inverse = Matrix()
    bpy.context.view_layer.update()
    o.matrix_basis = parent.matrix_world.inverted() @ world
    bpy.context.view_layer.update()


def middle(o):
    return sum((o.matrix_world @ Vector(c) for c in o.bound_box), Vector()) / 8


def export(name, uv_bits=12):
    bpy.context.view_layer.update()
    keep = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    pts = [o.matrix_world @ Vector(c) for o in keep for c in o.bound_box]
    size = [max(p[k] for p in pts) - min(p[k] for p in pts) for k in range(3)]
    os.makedirs(OUT, exist_ok=True)
    file = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=file, export_format='GLB', export_image_format='WEBP', export_image_quality=80,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_draco_position_quantization=14, export_draco_normal_quantization=8, export_draco_texcoord_quantization=uv_bits,
                              export_animations=False, export_yup=True, export_tangents=False)
    print(f'MODEL {name}: {os.path.getsize(file) / 1e6:.2f} MB, {sum(tris(o) for o in keep)} triangles, size {[round(s, 1) for s in size]} m')


# ---------- NASA's models ----------
def iss():
    objects = load('iss-d')
    small = ('Handrail', 'HandRail', 'Connectors')
    for o in [o for o in objects if any(s in o.name for s in small)]:
        objects.remove(o)
        bpy.data.objects.remove(o)
    # The file is mirrored ("JAPAN" reads backwards, Columbus on the left) and flies towards −X: one mirroring puts both right.
    # 10.093 units are the 108.5 m of the truss with the outer wings' masts.
    k = 108.5 / 10.093
    settle(objects, Matrix.Diagonal((-k, k, k, 1)))
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024 if any(s in i.name for s in ('AWE', 'Truss', 'USLab', 'Columbus_Diff')) else 512)
    # Small parts by much, hulls, radiators and wings hardly: they would warp.
    for o in objects:
        n, fine = tris(o), any(s in o.name for s in ('Detail', 'Payload', 'ORU', 'Kit', 'GITAI', 'SPDM', 'STP', 'Mast', 'Joint'))
        reduce(o, (0.05 if n > 20000 else 0.08 if n > 5000 else 0.2 if n > 800 else 0.4 if n > 200 else 1) if fine else 0.6 if n > 6000 else 1)
        if not fine:
            flatten(o)
        if any(s in o.name for s in ('Array', 'IROSA', 'Radiator')):
            o.data.shade_flat()
    print('MODEL iss: small parts', sum(tris(o) for o in objects if 'Detail' in o.name), 'wings', sum(tris(o) for o in objects if 'Array' in o.name or 'IROSA' in o.name))
    bpy.context.view_layer.update()
    groups = {'body': []}
    for o in objects:
        c = middle(o)
        side = 'port' if c.y > 0 else 'starboard'
        if abs(c.y) < 2.65 * k:
            groups['body'].append(o)
        elif 'Array' in o.name or 'IROSA' in o.name:
            # Wings: four on each side, at two places along the truss, forward and aft.
            place = 'outer' if abs(c.y) > 4.2 * k else 'inner'
            groups.setdefault((side, place), []).append((c.x, o))
        else:
            groups.setdefault(side, []).append(o)
    join(groups['body'], 'body')
    for side, sign in (('port', 1), ('starboard', -1)):
        alpha = node(f'alpha_{side}', (0, 0, 0))
        join(groups[side], f'truss_{side}', alpha)
        for place, y in (('inner', 3.43), ('outer', 4.96)):
            parts = groups[(side, place)]
            for way in (1, -1):
                mine = [o for x, o in parts if x * way > 0]
                beta = node(f"beta_{'mY' if sign > 0 else 'pY'}_{side}_{place}_{'fwd' if way > 0 else 'aft'}", (0, sign * y * k, 0), alpha)
                join(mine, f'wing_{side}_{place}_{way}', beta)
    export('iss')


def hubble():
    objects = load('hubble-a')
    settle(objects, Matrix.Scale(0.0254, 4))  # inches
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    join(objects, 'body')
    export('hubble')


def webb():
    objects = load('webb-b')
    settle(objects, Matrix())
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    join(objects, 'body')
    export('webb')


def voyager():
    objects = load('voyager-b')
    for o in [o for o in objects if o.name.startswith('_root')]:
        objects.remove(o)
        bpy.data.objects.remove(o)
    dish = next(o for o in objects if o.name == 'tex_02_AO')
    settle(objects, Matrix.Scale(3.66 / dish.dimensions.x, 4))  # the dish is 3.66 m wide
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    join(objects, 'body')
    export('voyager')


def without_root(objects):
    for o in [o for o in objects if o.name.startswith('_root')]:
        objects.remove(o)
        bpy.data.objects.remove(o)
    return objects


def cassini():
    objects = without_root(load('cassini-a'))
    settle(objects, Matrix())  # in metres already: the dish is 4 m wide
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    huygens = [o for o in objects if o.name.endswith('_h')]
    join([o for o in objects if o not in huygens], 'body')
    join(huygens, 'until_2004-12-25')  # set free that day, landed on Titan three weeks later
    export('cassini')


def juno():
    objects = without_root(load('juno-a'))
    settle(objects, Matrix())
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    join(objects, 'body')
    export('juno')


def rosetta():
    """In metres already. The file: wings along X, cells towards −Y, cameras +Y, dish up: turned so that the cameras look down."""
    objects = without_root(load('rosetta'))
    settle(objects, Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1))))
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)
    wings = [o for o in objects if o.name.startswith('panels')]
    lander = [o for o in objects if o.name.startswith('lander') or o.name == 'vents.004']
    join([o for o in objects if o not in wings and o not in lander], 'body')
    join(lander, 'until_2014-11-12_0835')  # Philae, set free then
    axis = middle(wings[0])
    alpha = node('alpha_wings', (axis.x, 0, axis.z))
    for k, o in enumerate(wings):
        hang(o, alpha)
        o.name = f'wing_{k}'
    export('rosetta')


def osiris_rex():
    """One mesh, 34.66 units wide for 6.2 m. The file: deck with cameras and capsule up, wings along Y, cells down: turned over. The many small
    solar cells become one picture."""
    o = next(x for x in load('osiris-rex') if x.type == 'MESH')
    k = 6.2 / 34.66
    settle([o], Matrix(((-k, 0, 0, 0), (0, k, 0, 0), (0, 0, -k, 0), (0, 0, 0, 1))))
    names = [m.name for m in o.data.materials]
    for m in list(bpy.data.materials):
        plain(m, lambda i: 1024)

    def split(test, name):
        bpy.ops.object.select_all(action='DESELECT')
        before = set(bpy.context.scene.objects)
        for p in o.data.polygons:
            p.select = test(p)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.context.tool_settings.mesh_select_mode = (False, False, True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.separate(type='SELECTED')
        bpy.ops.object.mode_set(mode='OBJECT')
        part = (set(bpy.context.scene.objects) - before).pop()
        part.name = name
        return part
    split(lambda p: names[p.material_index].startswith('SRC-'), 'until_2023-09-24_1042')  # the capsule with the sample, set free then
    cells = split(lambda p: 'SolarFaces' in names[p.material_index], 'cells')
    wings = split(lambda p: abs(p.center.y) > 6.55 * k, 'wings')
    pts = np.array([v.co for v in cells.data.vertices])
    bpy.data.objects.remove(cells)
    n = 480
    rng = np.random.default_rng(2)
    shade = np.kron(rng.uniform(0.75, 1.1, (24, 24)), np.ones((20, 20)))
    line = (np.arange(n) % 20 == 0)
    shade = np.where(line[:, None] | line[None, :], 1.7, shade)
    image = bpy.data.images.new('cells', n, n)
    image.pixels.foreach_set(np.dstack([shade * c for c in (0.11, 0.14, 0.30)] + [np.ones((n, n))]).astype(np.float32).ravel())
    image.pack()
    m = bpy.data.materials.new('cells')
    bsdf = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.5
    t = m.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = image
    m.node_tree.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    parts = [wings]
    for s in (-1, 1):
        q = pts[pts[:, 1] * s > 0]
        (x0, y0, _), (x1, y1, z) = q.min(0), q.max(0)
        mesh = bpy.data.meshes.new('cells')
        mesh.from_pydata([(x0, y0, z + 0.001), (x1, y0, z + 0.001), (x1, y1, z + 0.001), (x0, y1, z + 0.001)], [], [(0, 1, 2, 3)])
        uv = mesh.uv_layers.new(name=wings.data.uv_layers[0].name if wings.data.uv_layers else 'UVMap')
        for c, at in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
            c.uv = at
        mesh.materials.append(m)
        part = bpy.data.objects.new('cells', mesh)
        bpy.context.scene.collection.objects.link(part)
        parts.append(part)
    wings = join(parts, 'wing')
    root = np.array([v.co for v in wings.data.vertices])
    root = root[np.abs(root[:, 1]) < 7.0 * k].mean(0)  # where they hang on their motors
    print('MODEL axis of the wings', root)
    hang(wings, node('alpha_wings', (root[0], 0, root[2])))
    export('osiris-rex')


def bennu():
    """Asteroid Bennu as measured (scripts/build-bennu.py), km; the map lies on it by latitude and longitude (u 0.5: the prime meridian)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(filepath=os.path.join(CACHE, 'bennu.obj'), forward_axis='Y', up_axis='Z')
    o = bpy.context.selected_objects[0]
    o.name = 'bennu'
    o.data.shade_smooth()
    o.data.materials.clear()
    uv = o.data.uv_layers.new(name='UVMap')
    v = np.array([p.co for p in o.data.vertices])
    u = 0.5 + np.arctan2(v[:, 1], v[:, 0]) / (2 * math.pi)
    lat = np.arcsin(v[:, 2] / np.linalg.norm(v, axis=1)) / math.pi
    flat = np.hypot(v[:, 0], v[:, 1])
    for f in o.data.polygons:
        a = u[list(f.vertices)]
        if a.max() - a.min() > 0.5:  # across longitude 180°: on beyond the edge of the map
            a = np.where(a < 0.5, a + 1, a)
        for loop, x, k in zip(f.loop_indices, a, f.vertices):
            if flat[k] < 1e-5:  # the pole itself
                x = np.mean([y for y, j in zip(a, f.vertices) if j != k])
            uv.data[loop].uv = (x, 0.5 - lat[k])  # glTF counts from the top, the page's maps from the bottom
    export('bennu', 14)


def nucleus():
    """67P as measured; how much sky every point sees (ambient occlusion) as its brightness: the waist between the two halves lies deep."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(filepath=os.path.join(CACHE, '67p.obj'), forward_axis='Y', up_axis='Z')
    o = bpy.context.selected_objects[0]
    o.name = '67p'
    o.data.shade_smooth()
    o.data.materials.clear()
    m = bpy.data.materials.new('nucleus')
    o.data.materials.append(m)
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    rng = np.random.default_rng(1)
    dirs = rng.normal(size=(160, 3))
    dirs /= np.linalg.norm(dirs, axis=1)[:, None]
    seen = []
    for v in o.data.vertices:
        n = np.array(v.normal)
        d = dirs * np.sign(dirs @ n)[:, None]
        w = d @ n
        free = [tree.ray_cast(v.co + v.normal * 0.01, Vector(x))[0] is None for x in d]
        seen.append(float((w * free).sum() / w.sum()))
    layer = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for k, s in enumerate(seen):
        layer.data[k].color = (s, s, s, 1)
    nodes = m.node_tree.nodes
    c = nodes.new('ShaderNodeVertexColor')
    c.layer_name = 'Color'
    m.node_tree.links.new(c.outputs['Color'], next(n for n in nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
    print('MODEL 67p: sky seen', round(min(seen), 2), 'to', round(max(seen), 2))
    export('67p')


# ---------- built from published sizes ----------
def kit():
    """Tools and materials for models of our own."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.context.scene.collection

    def material(name, colour, rough=0.6, metal=0.0, image=None):
        m = bpy.data.materials.new(name)
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*colour, 1)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        if image:
            t = m.node_tree.nodes.new('ShaderNodeTexImage')
            t.image = image
            m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
        return m

    def picture(name, rgb):
        h, w, _ = rgb.shape
        i = bpy.data.images.new(name, w, h)
        i.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel())
        i.pack()
        return i

    rng = np.random.default_rng(1)
    # Solar cells: dark blue squares with thin light lines; every eighth line is a fold.
    n = 256
    cells = np.ones((n, n, 3)) * (0.05, 0.07, 0.17) * (0.9 + 0.2 * np.kron(rng.random((16, 16)), np.ones((16, 16))))[:, :, None]
    cells[::16, :] = cells[:, ::16] = (0.30, 0.30, 0.34)
    cells[:, 0:3] = (0.62, 0.55, 0.40)
    # White insulation in mats, with seams.
    mats = np.ones((n, n, 3)) * 0.80 * (0.94 + 0.12 * np.kron(rng.random((8, 8)), np.ones((32, 32))))[:, :, None]
    mats[::32, :] = mats[:, ::32] = 0.55
    white, grey = material('insulation', (0.8, 0.8, 0.8), 0.7, image=picture('mats', mats)), material('metal', (0.45, 0.46, 0.48), 0.5)
    sun, back = material('cells', (0.05, 0.07, 0.17), 0.45, image=picture('cells', cells)), material('wing back', (0.55, 0.42, 0.22), 0.6)
    dark, red = material('dark', (0.04, 0.04, 0.05), 0.5), material('red', (0.6, 0.03, 0.03), 0.6)

    def mesh(name, verts, faces, mat, uvs=None, smooth=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        me.materials.append(mat)
        if uvs:
            layer = me.uv_layers.new()
            for p in me.polygons:
                for li, uv in zip(p.loop_indices, uvs[p.index]):
                    layer.data[li].uv = uv
        if smooth:
            me.shade_smooth()
            me.set_sharp_from_angle(angle=0.6)
        o = bpy.data.objects.new(name, me)
        col.objects.link(o)
        return o

    def turned(profile, axis, at, mat, seg=40):
        """A body of revolution: profile [(along, radius)…] along axis ('x', 'y', 'z' or a vector), starting at `at`."""
        d = Vector({'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[axis] if isinstance(axis, str) else axis).normalized()
        u = d.orthogonal().normalized()
        v = d.cross(u)
        verts, faces, uvs = [], [], []
        for s, r in profile:
            for k in range(seg):
                a = 2 * math.pi * k / seg
                verts.append(Vector(at) + d * s + (u * math.cos(a) + v * math.sin(a)) * r)
        for j in range(len(profile) - 1):
            for k in range(seg):
                q = (k + 1) % seg
                faces.append((j * seg + k, j * seg + q, (j + 1) * seg + q, (j + 1) * seg + k))
                s0, s1 = profile[j][0] / 6, profile[j + 1][0] / 6
                if abs(s1 - s0) < 1e-6:
                    s1 = s0 + (profile[j][1] - profile[j + 1][1]) / 6
                uvs.append([(k / seg * 2, s0), ((k + 1) / seg * 2, s0), ((k + 1) / seg * 2, s1), (k / seg * 2, s1)])
        for j in (0, len(profile) - 1):
            ring = [j * seg + k for k in range(seg)]
            faces.append(tuple(reversed(ring)) if j == 0 else tuple(ring))
            uvs.append([(0.1 + 0.2 * math.cos(2 * math.pi * k / seg), 0.1 + 0.2 * math.sin(2 * math.pi * k / seg)) for k in range(seg)])
        return mesh('turned', verts, faces, mat, uvs, smooth=True)

    def box(lo, hi, mat):
        (a, b, c), (d, e, f) = lo, hi
        verts = [(a, b, c), (d, b, c), (d, e, c), (a, e, c), (a, b, f), (d, b, f), (d, e, f), (a, e, f)]
        return mesh('box', verts, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat)

    def wing(start, along, across, length, width, gap=0.18):
        """Flat wing, cells towards +Z, golden back; a mast and its box at the root."""
        s, a, c = Vector(start), Vector(along), Vector(across)
        out = []
        for side in (-1, 1):  # two blankets with the mast between them
            lo, hi = side * gap, side * (width / 2)
            p = [s + a * 0.6 + c * lo, s + a * length + c * lo, s + a * length + c * hi, s + a * 0.6 + c * hi]
            if (p[1] - p[0]).cross(p[2] - p[1]).z < 0:
                p = [p[0], p[3], p[2], p[1]]
            run = [((x - s).dot(a) / 4.0, (x - s).dot(c) / 4.0) for x in p]
            out.append(mesh('cells', p, [(0, 1, 2, 3)], sun, [run]))
            out.append(mesh('back', [x - Vector((0, 0, 0.03)) for x in p], [(3, 2, 1, 0)], back))
        if gap:
            out.append(turned([(0, 0.11), (length, 0.11)], a, s, grey, 8))
        for at in (0.35, length):
            q, w = s + a * at, c * (width / 2)
            e = a * 0.14 + Vector((0, 0, 0.1))
            lo, hi = q - w - e, q + w + e
            out.append(box([min(x, y) for x, y in zip(lo, hi)], [max(x, y) for x, y in zip(lo, hi)], grey))
        return out

    return SimpleNamespace(material=material, picture=picture, turned=turned, box=box, wing=wing, white=white, grey=grey, dark=dark, red=red, rng=rng)


def tiangong():
    """Tianhe 16.6 m long, 4.2 m wide; Wentian (starboard) and Mengtian (port) 17.9 m, 4.2 m; wings 12.6 m (Tianhe), 27 m (the two labs)."""
    k = kit()
    turned, box, wing, white, grey, dark, red = k.turned, k.box, k.wing, k.white, k.grey, k.dark, k.red
    body = []
    # Tianhe, along the way it flies: hub in front, narrow part, wide part, engines behind.
    body.append(turned([(0, 1.25), (1.9, 1.5), (2.0, 2.0), (2.15, 2.1), (8.1, 2.1), (8.3, 1.95), (9.0, 1.42), (13.6, 1.4), (13.8, 1.2)], 'x', (-8.3, 0, 0), white))
    ball = [(-1.4 * math.cos(math.pi * k / 16), 1.4 * math.sin(math.pi * k / 16) + 0.001) for k in range(17)]
    hub = (6.75, 0, 0)
    body.append(turned(ball, 'x', hub, white))
    for d in ((1, 0, 0), (0, 0, -1), (0, 0, 1)):  # docking ports: ahead, below, and the hatch above
        body.append(turned([(1.1, 0.75), (1.5, 0.75), (1.52, 0.62), (1.62, 0.6)], d, hub, grey, 28))
        body.append(turned([(1.6, 0.45), (1.64, 0.4)], d, hub, dark, 28))
    body.append(turned([(0, 0.6), (0.5, 0.75), (0.55, 0.75)], 'x', (-8.8, 0, 0), grey, 28))
    for a in range(4):
        y, z = 1.05 * math.cos(math.pi / 4 + a * math.pi / 2), 1.05 * math.sin(math.pi / 4 + a * math.pi / 2)
        body.append(turned([(0, 0.24), (0.45, 0.1)], 'x', (-8.7, y, z), dark, 16))
    for x in (-5.9, -4.2, -2.5, -0.9, 2.5, 4.1):  # rings of handrails and frames
        r = 2.13 if x < 0 else 1.43
        body.append(turned([(0, r), (0.07, r)], 'x', (x, 0, 0), grey))
    body.append(box((-4.6, -0.7, -2.2), (-3.4, 0.7, -2.08), red))  # the flag's place
    # The big arm, folded along the hull (10 m).
    arm = [(5.6, -1.0, -1.35), (1.4, -1.25, -1.75), (-3.4, -0.9, -2.5)]
    for p, q in zip(arm, arm[1:]):
        body.append(turned([(0, 0.16), ((Vector(q) - Vector(p)).length, 0.16)], Vector(q) - Vector(p), p, grey, 12))
        body.append(turned([(-0.25, 0.22), (0.25, 0.22)], 'y', p, grey, 12))

    core = node('alpha_core', (2.0, 0, 0))
    for sign in (1, -1):
        for o in wing((2.0, sign * 1.4, 0), (0, sign, 0), (1, 0, 0), 12.6, 5.0):
            hang(o, core)

    # The labs to the sides of the hub; Wentian with its airlock, Mengtian with the cargo lock.
    for name, sign in (('mengtian', 1), ('wentian', -1)):
        start = (hub[0], sign * 1.3, 0)
        profile = [(0, 0.8), (0.4, 0.9), (1.5, 2.0), (1.65, 2.1), (9.6, 2.1), (9.8, 1.95), (10.4, 1.45), (14.4, 1.45), (14.6, 1.6), (17.0, 1.6), (17.2, 1.3)]
        body.append(turned(profile, (0, sign, 0), start, white))
        for s in (3.0, 5.2, 7.4, 9.3):
            body.append(turned([(s, 2.13), (s + 0.07, 2.13)], (0, sign, 0), start, grey))
        body.append(turned([(1.3, 0.62), (1.55, 0.62)], (0, 0, -1), (hub[0], sign * 13.6, 0), grey, 24))
        for z in (-1, 1):  # boxes for experiments outside
            for s in (2.6, 4.6, 6.6):
                y = sorted((sign * (1.3 + s), sign * (1.3 + s + 1.2)))
                body.append(box((hub[0] + 2.0, y[0], z * 0.9 - 0.35), (hub[0] + 2.45, y[1], z * 0.9 + 0.35), grey))
        end = sign * 19.2
        alpha = node(f'alpha_{name}', (hub[0], end, 0))
        hang(turned([(-0.9, 0.5), (0.9, 0.5)], 'y', (hub[0], end, 0), grey, 20), alpha)
        for way in (1, -1):
            beta = node(f"beta_pZ_{name}_{'fwd' if way > 0 else 'aft'}", (hub[0], end, 0), alpha)
            parts = wing((hub[0] + way * 1.0, end, 0), (way, 0, 0), (0, 1, 0), 27.0, 4.1)
            hang(join(parts, f'wing_{name}_{way}'), beta)
            hang(turned([(0, 0.15), (1.1, 0.15)], (way, 0, 0), (hub[0], end, 0), grey, 10), alpha)
    join(body, 'body')
    export('tiangong')


def orion():
    """Capsule 5.02 m wide, 3.3 m high, sides 32.5° steep; service module (ESA) 4.1 m wide, about 4 m with the engine; four wings of three
    panels, 7 m long, 19 m from tip to tip. Built upside down (tip towards −Z, cells towards +Z), turned over at the end."""
    k = kit()
    turned, box, wing, white, grey, dark = k.turned, k.box, k.wing, k.white, k.grey, k.dark
    n = 256
    # The capsule's tiles under silver tape.
    tiles = np.ones((n, n, 3)) * (0.50, 0.51, 0.54) * (0.85 + 0.3 * np.kron(k.rng.random((32, 32)), np.ones((8, 8))))[:, :, None]
    tiles[::8, :] = tiles[:, ::8] = 0.24
    silver = k.material('tape', (0.5, 0.5, 0.55), 0.45, image=k.picture('tiles', tiles))
    foil = k.material('foil', (0.62, 0.60, 0.56), 0.45)
    shield, up, down = k.material('heat shield', (0.30, 0.22, 0.17), 0.8), (0, 0, -1), (0, 0, 1)
    body = [
        turned([(0.0, 2.36), (0.10, 2.48), (0.28, 2.51)], up, (0, 0, 0), shield, 56),
        turned([(0.28, 2.51), (0.42, 2.46), (2.50, 1.14), (2.62, 1.02)], up, (0, 0, 0), silver, 56),
        turned([(2.62, 1.02), (2.95, 0.96), (3.0, 0.80)], up, (0, 0, 0), white, 40),
        turned([(3.0, 0.80), (3.22, 0.78), (3.3, 0.66)], up, (0, 0, 0), grey, 40),
        turned([(3.3, 0.60), (3.32, 0.50)], up, (0, 0, 0), dark, 40),
        # Adapter, the cylinder with its radiators, the tanks' end under foil.
        turned([(0.02, 2.34), (0.10, 2.50), (0.62, 2.50), (0.80, 2.12)], down, (0, 0, 0), white, 56),
        turned([(0.80, 2.05), (2.75, 2.05)], down, (0, 0, 0), white, 56),
        turned([(2.75, 2.05), (3.10, 2.02), (3.30, 1.75), (3.34, 0.60)], down, (0, 0, 0), foil, 56),
        turned([(3.2, 0.26), (3.45, 0.24), (3.6, 0.36), (3.9, 0.52), (4.35, 0.64)], down, (0, 0, 0), dark, 32),
    ]
    for z in (0.80, 1.42, 2.06, 2.72):
        body.append(turned([(0, 2.08), (0.05, 2.08)], down, (0, 0, z), grey, 56))
    for q in range(4):
        a = q * math.pi / 2
        for d in (-0.17, 0.17):  # eight helper engines in pairs
            at = (1.45 * math.cos(a + d), 1.45 * math.sin(a + d), 3.2)
            body.append(turned([(0, 0.07), (0.15, 0.06), (0.42, 0.16)], down, at, dark, 14))
    for q in range(6):  # small thrusters
        pod = [box((2.04, -0.2, 2.35), (2.26, 0.2, 2.65), grey)] + [turned([(0, 0.05), (0.16, 0.09)], (0, s, 0), (2.16, s * 0.2, 2.5), dark, 10) for s in (-1, 1)]
        settle(pod, Matrix.Rotation(math.radians(60 * q + 15), 4, 'Z'))
        body += pod
    for a in (-34, -12, 12, 34):  # windows
        pane = turned([(0, 0.17), (0.03, 0.16)], (math.cos(math.radians(32.5)), 0, -math.sin(math.radians(32.5))), (1.80, 0, -1.42), dark, 20)
        settle([pane], Matrix.Rotation(math.radians(a), 4, 'Z'))
        body.append(pane)
    for q in range(4):
        arm = wing((2.0, 0, 2.5), (1, 0, 0), (0, 1, 0), 7.5, 2.0, gap=0.0)
        arm.append(turned([(0, 0.07), (0.7, 0.07)], 'x', (2.0, 0, 2.5), grey, 10))
        for x in (4.9, 7.2):  # between its three panels
            arm.append(box((x - 0.04, -1.0, 2.46), (x + 0.04, 1.0, 2.52), grey))
        settle(arm, Matrix.Rotation(math.radians(45 + 90 * q), 4, 'Z'))
        body += arm
    settle(body, Matrix.Rotation(math.pi, 4, 'X'))
    join(body, 'body')
    export('orion')


wanted = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for f in (iss, hubble, webb, voyager, tiangong, cassini, juno, orion, rosetta, osiris_rex, nucleus, bennu):
    if not wanted or f.__name__ in wanted:
        f()
