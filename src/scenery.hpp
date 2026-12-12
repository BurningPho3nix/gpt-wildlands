#pragma once
#include "types.hpp"

#include <vulkan/vulkan.h>
#include <map>
#include <vector>

namespace vws
{

struct Bounds {
    Vec3 lo{1e6f, 1e6f, 1e6f}, hi{-1e6f, -1e6f, -1e6f};
    void include(Vec3 p)
    {
        lo = {std::min(lo.x, p.x), std::min(lo.y, p.y), std::min(lo.z, p.z)};
        hi = {std::max(hi.x, p.x), std::max(hi.y, p.y), std::max(hi.z, p.z)};
    }

    VkRect2D screen(const Mat4 &view, VkExtent2D size) const
    {
        Bounds ndc;
        int behind = 0;
        for (float x : {lo.x, hi.x})
            for (float y : {lo.y, hi.y})
                for (float z : {lo.z, hi.z}) {
                    const auto &m = view.m;
                    const float w = m[3] * x + m[7] * y + m[11] * z + m[15];
                    if (w <= .001f) {
                        ++behind;
                        continue;
                    }
                    ndc.include({(m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
                                 (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, 0});
                }
        if (behind == 8)
            return {};
        // A box crossing the eye plane has unbounded projected coordinates.
        if (behind)
            return {{0, 0}, size};
        auto pixel = [](float n, int limit, bool upper) {
            const float p = clamp((n * .5f + .5f) * limit, 0, float(limit));
            return int(upper ? std::ceil(p) : std::floor(p));
        };
        int x = pixel(ndc.lo.x, size.width, false), y = pixel(ndc.lo.y, size.height, false);
        return {{x, y},
                {uint32_t(pixel(ndc.hi.x, size.width, true) - x), uint32_t(pixel(ndc.hi.y, size.height, true) - y)}};
    }

    Bounds mirrored() const { return {{lo.x, lo.y, 2 * MirrorFaceZ - hi.z}, {hi.x, hi.y, 2 * MirrorFaceZ - lo.z}}; }
};

inline bool overlaps(VkRect2D a, VkRect2D b)
{
    return a.extent.width && a.extent.height && b.extent.width && b.extent.height &&
           a.offset.x < int(b.offset.x + b.extent.width) && b.offset.x < int(a.offset.x + a.extent.width) &&
           a.offset.y < int(b.offset.y + b.extent.height) && b.offset.y < int(a.offset.y + a.extent.height);
}

struct SceneryBatch {
    Bounds box;
    uint32_t first, count;
};

inline std::vector<SceneryBatch> partitionScenery(std::vector<Vertex> &sorted, const std::vector<Vertex> &triangles)
{
    std::map<std::pair<int, int>, std::vector<uint32_t>> cells;
    for (uint32_t i = 0; i < triangles.size(); i += 3) {
        Vec3 center = (triangles[i].position + triangles[i + 1].position + triangles[i + 2].position) / 3.f;
        cells[{int(std::floor(center.x / 24)), int(std::floor(center.z / 24))}].push_back(i);
    }
    std::vector<SceneryBatch> batches;
    sorted.reserve(triangles.size());
    for (const auto &[cell, starts] : cells) {
        SceneryBatch b{{}, uint32_t(sorted.size()), uint32_t(starts.size() * 3)};
        for (auto first : starts)
            for (uint32_t j = first; j < first + 3; ++j) {
                sorted.push_back(triangles[j]);
                b.box.include(triangles[j].position);
            }
        batches.push_back(b);
    }
    return batches;
}
} // namespace vws
