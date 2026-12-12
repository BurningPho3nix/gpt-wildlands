#include "models.hpp"
#include "model_data.hpp"

#include <sstream>
#include <limits>

namespace vws
{

Models::Models()
{
    std::unordered_map<std::string, Vec3> palette;
    std::string line, tag, name;
    std::istringstream materials(stationMtl);
    while (std::getline(materials, line)) {
        std::istringstream row(line);
        row >> tag;
        if (tag == "newmtl")
            row >> name;
        if (tag == "Kd")
            row >> palette[name].x >> palette[name].y >> palette[name].z;
    }

    std::vector<Vec3> points;
    MeshPart *part = nullptr;
    Vec3 color;
    std::istringstream mesh(stationObj);
    while (std::getline(mesh, line)) {
        std::istringstream row(line);
        row >> tag;
        if (tag == "o") {
            row >> name;
            const auto split = name.find('.');
            part = &models[name.substr(0, split)].emplace_back();
            if (split != std::string::npos) {
                const auto limb = name.substr(split + 1);
                part->gait = (limb == "frontL" || limb == "hindR") ? 1 : -1;
            }
        } else if (tag == "v") {
            auto &v = points.emplace_back();
            row >> v.x >> v.y >> v.z;
        } else if (tag == "usemtl") {
            row >> name;
            color = palette.at(name);
        } else if (tag == "f") {
            size_t i, j, k;
            if (!part || !(row >> i >> j >> k))
                throw std::runtime_error("Invalid field station face");
            const Vec3 a = points.at(i - 1), b = points.at(j - 1), c = points.at(k - 1);
            const Vec3 normal = cross(b - a, c - a).normalized();
            for (auto p : {a, b, c})
                part->vertices.push_back({p, color, normal});
        }
    }
    for (auto &[model, parts] : models) {
        for (auto &limb : parts) {
            if (!limb.gait)
                continue;
            float top = -std::numeric_limits<float>::infinity();
            for (const auto &v : limb.vertices)
                top = std::max(top, v.position.y);
            int count = 0;
            for (const auto &v : limb.vertices) {
                if (v.position.y > top - .055f) {
                    limb.pivot += v.position;
                    ++count;
                }
            }
            limb.pivot = limb.pivot / float(count);
        }
    }
}

void Models::append(std::vector<Vertex> &out, const std::string &name, Vec3 origin, float scale, float yaw,
                    float phase) const
{
    const float c = std::cos(yaw * DegToRad), s = std::sin(yaw * DegToRad);
    for (const auto &part : parts(name)) {
        const float angle = part.gait * std::sin(phase) * .37f;
        const float lc = std::cos(angle), ls = std::sin(angle);
        auto rotate = [&](Vec3 p) {
            const float x = lc * p.x - ls * p.y;
            return Vec3{c * x + s * p.z, ls * p.x + lc * p.y, -s * x + c * p.z};
        };
        const Vec3 pivot = {c * part.pivot.x + s * part.pivot.z, part.pivot.y, -s * part.pivot.x + c * part.pivot.z};
        const Vec3 base = origin + pivot * scale;
        for (const Vertex &v : part.vertices)
            out.push_back({base + rotate(v.position - part.pivot) * scale, v.color, rotate(v.normal)});
    }
}
} // namespace vws
