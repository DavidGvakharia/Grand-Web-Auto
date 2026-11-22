"""Run with Blender: blender -b -t 2 -P scripts/prepare-spectral.py -- source.glb public/assets"""

from math import pi
from pathlib import Path
import re
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector


source, output = map(Path, sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
source_objects = list(bpy.context.scene.objects)
output.mkdir(parents=True, exist_ok=True)


def material(name, color, roughness, metallic=0, emission=0, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Alpha"].default_value = alpha
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    if name == "Paint":
        shader.inputs["Coat Weight"].default_value = 0.36
    if alpha < 1:
        mat.surface_render_method = 'BLENDED'
    return mat


materials = {
    "Paint": material("Paint", (0.028, 0.225, 0.29), 0.32, 0.28),
    "PaintShadow": material("PaintShadow", (0.014, 0.105, 0.15), 0.42, 0.22),
    "Glass": material("Glass", (0.11, 0.17, 0.20), 0.18, 0.28, alpha=0.77),
    "Trim": material("Trim", (0.038, 0.044, 0.054), 0.62),
    "Metal": material("Metal", (0.23, 0.26, 0.29), 0.37, 0.46),
    "Rubber": material("Rubber", (0.033, 0.036, 0.041), 0.8),
    "Cabin": material("Cabin", (0.20, 0.058, 0.044), 0.68),
    "Headlamp": material("Headlamp", (0.57, 0.73, 0.93), 0.26, emission=1),
    "Taillamp": material("Taillamp", (0.57, 0.012, 0.019), 0.28, emission=1),
}
aliases = {
    "Spectral Blue": "Paint", "Midnight Blue": "PaintShadow", "Smoked Smart Glass": "Glass",
    "Machined Chrome": "Metal", "Brushed Aluminum": "Metal", "Badge Gold": "Metal",
    "Performance Rubber": "Rubber", "Tire Sidewall Ink": "Rubber", "Burgundy": "Cabin",
    "Headlamp White": "Headlamp", "Tail Lamp Red": "Taillamp",
}
skip = ("Badge_", "Plate_Text", "Front_Subframe", "Rear_Subframe", "Engine_", "Radiator_", "Front_Radiator")
wheel_roles = re.compile(r"^(Front|Rear)_(Left|Right)_(.+)$")
wheel_parts = ("Tire", "Rim_Base", "Spoke_", "Hub", "Brake_Disc", "Brake_Hat", "Sidewall_Bead")
assemblies = {}


def longitudinal(x):
    front, rear = 1.37, -1.48
    if x > front:
        return 1.36 + (x - front) * 0.67
    if x < rear:
        return -1.28 + (x - rear) * 0.68
    return -1.28 + (x - rear) * 2.64 / (front - rear)


body_matrix = Matrix(((0, 0.866, 0, 0), (-2.64 / 2.85, 0, 0, -0.091), (0, 0, 0.92, -0.658), (0, 0, 0, 1)))


def cabin_height(value):
    # Restore headroom in the fitted coupe while retaining the existing chassis dimensions.
    return 0.92 * value - 0.658 + min(1, max(0, (value - 0.96) / 0.47)) * 0.22


def cut_doorway(mesh):
    geometry = bmesh.new()
    geometry.from_mesh(mesh)
    for axis, extent in ((0, -0.807), (0, 0.427), (1, 0.51), (2, 0.582), (2, 1.31)):
        center, normal = Vector((0, 0, 0)), Vector((0, 0, 0))
        center[axis] = extent
        normal[axis] = 1
        bmesh.ops.bisect_plane(geometry, geom=list(geometry.verts) + list(geometry.edges) + list(geometry.faces),
                               dist=0.0001, plane_co=center, plane_no=normal)
    faces = []
    for face in geometry.faces:
        x, y, z = face.calc_center_median()
        if -0.807 < x < 0.427 and y > 0.51 and 0.582 < z < 1.31:
            faces.append(face)
    bmesh.ops.delete(geometry, geom=faces, context='FACES')
    geometry.to_mesh(mesh)
    geometry.free()


def orient_mesh(obj, assembly):
    mesh = obj.data.copy()
    mesh.transform(obj.matrix_world)
    if obj.name in ("BODY_Shell_Hero", "CABIN_Roof_Shell", "R_Shoulder_Line", "R_Lower_Sculpt_Line"):
        cut_doorway(mesh)
    if "_Fender_Lip_" in obj.name:
        geometry = bmesh.new()
        geometry.from_mesh(mesh)
        bmesh.ops.delete(geometry, geom=[vertex for vertex in geometry.verts if vertex.co.z < 0.46], context='VERTS')
        geometry.to_mesh(mesh)
        geometry.free()
    if obj.name.startswith(("Driver_", "Passenger_")):
        offset = -0.51 if obj.name.endswith("_Headrest") else -0.32
        mesh.transform(Matrix.Translation(Vector((0, 0, offset))))
    if assembly.startswith("Wheel_"):
        front, left = assembly[-2] == "F", assembly[-1] == "L"
        hub = Vector((1.37 if front else -1.48, -1.015 if left else 1.015, 0.53))
        mesh.transform(Matrix.Translation(-hub))
        radial = 0.34 / 0.54
        mesh.transform(Matrix(((0, 0.66, 0, 0), (-radial, 0, 0, 0), (0, 0, radial, 0), (0, 0, 0, 1))))
    else:
        if obj.name == "Digital_Gauge_Cluster" or assembly == "Steering_Wheel":
            mesh.transform(Matrix.Translation(Vector((-0.14, 0.98, 0))))
        source_coords = [(v.co.x, v.co.z) for v in mesh.vertices]
        mesh.transform(body_matrix)
        for v, (fore_aft, height) in zip(mesh.vertices, source_coords):
            v.co.y = -longitudinal(fore_aft)
            v.co.z = cabin_height(height)
    mesh.update()
    return mesh


for obj in source_objects:
    if obj.type != 'MESH' or obj.name.startswith(skip):
        continue
    assembly = "Chassis"
    mounted = wheel_roles.match(obj.name)
    if mounted:
        axle, side, part = mounted.groups()
        if not part.startswith(wheel_parts) or part.startswith("Tire_Block"):
            continue
        assembly = f"Wheel_{axle[0]}{side[0]}"
    if obj.parent and obj.parent.name == "STEERING_INPUT_CTRL":
        assembly = "Steering_Wheel"
    if (obj.parent and obj.parent.name == "DOOR_R_CTRL") or obj.name in (
        "R_Door_Handle", "R_Glass_Main", "Door_Panel_0.72", "Door_Accent_0.72"
    ):
        assembly = "Driver_Door"
    original_mat = obj.data.materials[0].name
    target = next((value for prefix, value in aliases.items() if original_mat.startswith(prefix)), "Trim")
    if obj.name.startswith("Headlight_LED"):
        target = "Headlamp"
    mesh = orient_mesh(obj, assembly)
    mesh.materials.clear()
    mesh.materials.append(materials[target])
    for face in mesh.polygons:
        face.material_index = 0
    fitted = bpy.data.objects.new(assembly, mesh)
    bpy.context.collection.objects.link(fitted)
    assemblies.setdefault(assembly, []).append(fitted)

for obj in source_objects:
    bpy.data.objects.remove(obj, do_unlink=True)

for name, parts in assemblies.items():
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    active = parts[0]
    bpy.context.view_layer.objects.active = active
    bpy.ops.object.join()
    active.name = name
    if name == "Steering_Wheel":
        # The steering hub is a separate local attachment in the glTF.
        center = Vector((0.866 * 0.49, -longitudinal(0.26), cabin_height(1.18)))
        active.data.transform(Matrix.Translation(-center))
        active.data.transform(Matrix.Rotation(pi / 2, 4, 'Z'))
        active.location = center
    if name == "Driver_Door":
        center = Vector((0.866 * 0.88, -longitudinal(0.42), cabin_height(0.82)))
        active.data.transform(Matrix.Translation(-center))
        active.location = center

for suffix, ratio in (("near", 0.64), ("far", 0.23)):
    for obj in bpy.context.scene.objects:
        modifier = obj.modifiers.new("Runtime LOD", 'DECIMATE')
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
    bpy.ops.export_scene.gltf(
        filepath=str((output / f"spectral-falcon-{suffix}.glb").resolve()),
        export_format='GLB',
        export_animations=False,
        export_apply=True,
        export_yup=True,
    )
    for obj in bpy.context.scene.objects:
        obj.modifiers.clear()
