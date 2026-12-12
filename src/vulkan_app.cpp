#include "vulkan_app.hpp"

namespace vws
{

void VulkanApp::initVulkan()
{
    createInstance();
    if (!SDL_Vulkan_CreateSurface(window, instance, nullptr, &surface)) {
        throw std::runtime_error(std::string("SDL_Vulkan_CreateSurface failed: ") + SDL_GetError());
    }
    pickPhysicalDevice();
    createLogicalDevice();
    createSwapchain();
    createImageViews();
    createRenderPass();
    const VkFormat shadowFormat =
        findSupportedFormat(physicalDevice, {VK_FORMAT_D16_UNORM, VK_FORMAT_D32_SFLOAT}, VK_IMAGE_TILING_OPTIMAL,
                            VK_FORMAT_FEATURE_DEPTH_STENCIL_ATTACHMENT_BIT | VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT);
    createDepthImage(shadowFormat, {ShadowMap::extent, ShadowMap::extent}, VK_IMAGE_USAGE_SAMPLED_BIT,
                     VK_IMAGE_ASPECT_DEPTH_BIT, shadows.image, shadows.memory, shadows.view);
    VkFormatProperties shadowFeatures;
    vkGetPhysicalDeviceFormatProperties(physicalDevice, shadowFormat, &shadowFeatures);
    shadows.init(device, shadowFormat,
                 (shadowFeatures.optimalTilingFeatures & VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT) != 0);
    worldVertex = createShaderModule(compileShader(VertexShader.c_str(), shaderc_vertex_shader, "world.vert"));
    worldFragment = createShaderModule(compileShader(FragmentShader.c_str(), shaderc_fragment_shader, "world.frag"));
    createPipelines();
    createDepthResources();
    createFramebuffers();
    createCommandPool();
    createCommandBuffers();
    createSyncObjects();
    std::vector<Vertex> scenery;
    sceneryBatches = partitionScenery(scenery, game.landscape());
    game.buildMirrorMask(mirrorMaskTriangles);
    for (const auto &corner : mirrorMaskTriangles)
        mirrorBounds.include(corner.position);
    uploadVertices(sceneryStream, scenery);
}

void VulkanApp::createPipelines()
{
    VkPushConstantRange pushRange{};
    pushRange.stageFlags = VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT;
    pushRange.offset = 0;
    pushRange.size = sizeof(PushConstantData);
    VkPipelineLayoutCreateInfo layoutInfo{};
    layoutInfo.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    layoutInfo.setLayoutCount = 1;
    layoutInfo.pSetLayouts = &shadows.layout;
    layoutInfo.pushConstantRangeCount = 1;
    layoutInfo.pPushConstantRanges = &pushRange;
    if (vkCreatePipelineLayout(device, &layoutInfo, nullptr, &pipelineLayout) != VK_SUCCESS) {
        throw std::runtime_error("vkCreatePipelineLayout failed");
    }
    sunPipeline = createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, true, true, false, StencilMode::Off,
                                 VK_COMPARE_OP_LESS, true);
    trianglePipeline = createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, true, true, true, StencilMode::Off);
    linePipeline = createPipeline(VK_PRIMITIVE_TOPOLOGY_LINE_LIST, true, true, true, StencilMode::Off);
    hudTriangles = createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, false, false, true, StencilMode::Off);
    hudLines = createPipeline(VK_PRIMITIVE_TOPOLOGY_LINE_LIST, false, false, true, StencilMode::Off);
    mirrorMaskPipeline =
        createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, true, false, false, StencilMode::WriteMirror);
    // Depth-clear pipeline: writes far-plane depth in the stencil-masked mirror region
    mirrorDepthClearPipeline = createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, true, true, true,
                                              StencilMode::TestMirror, VK_COMPARE_OP_ALWAYS);
    // Reflected pipelines now have depth test+write so occluded faces are properly hidden
    reflectedTrianglePipeline =
        createPipeline(VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST, true, true, true, StencilMode::TestMirror);
    reflectedLinePipeline = createPipeline(VK_PRIMITIVE_TOPOLOGY_LINE_LIST, true, true, true, StencilMode::TestMirror);
}

void VulkanApp::createDepthImage(VkFormat format, VkExtent2D extent, VkImageUsageFlags extraUsage,
                                 VkImageAspectFlags aspect, VkImage &image, VkDeviceMemory &memory, VkImageView &view)
{
    VkImageCreateInfo imageInfo{};
    imageInfo.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
    imageInfo.imageType = VK_IMAGE_TYPE_2D;
    imageInfo.extent = {extent.width, extent.height, 1};
    imageInfo.mipLevels = 1;
    imageInfo.arrayLayers = 1;
    imageInfo.format = format;
    imageInfo.tiling = VK_IMAGE_TILING_OPTIMAL;
    imageInfo.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    imageInfo.usage = VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT | extraUsage;
    imageInfo.samples = VK_SAMPLE_COUNT_1_BIT;
    imageInfo.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    if (vkCreateImage(device, &imageInfo, nullptr, &image) != VK_SUCCESS) {
        throw std::runtime_error("vkCreateImage failed");
    }
    VkMemoryRequirements requirements;
    vkGetImageMemoryRequirements(device, image, &requirements);
    VkMemoryAllocateInfo allocInfo{};
    allocInfo.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    allocInfo.allocationSize = requirements.size;
    allocInfo.memoryTypeIndex =
        findMemoryType(physicalDevice, requirements.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (vkAllocateMemory(device, &allocInfo, nullptr, &memory) != VK_SUCCESS) {
        throw std::runtime_error("vkAllocateMemory depth failed");
    }
    vkBindImageMemory(device, image, memory, 0);
    view = createImageView(image, format, aspect);
}

void VulkanApp::recordCommandBuffer(VkCommandBuffer commandBuffer, uint32_t imageIndex, uint32_t triCount,
                                    uint32_t lineCount, uint32_t reflectionTriCount, uint32_t reflectionLineCount,
                                    uint32_t mirrorMaskTriCount, uint32_t depthClearTriCount, uint32_t mirrorTriCount,
                                    uint32_t mirrorLineCount, uint32_t overlayTriCount, uint32_t overlayLineCount,
                                    VkRect2D mirrorScissor)
{
    VkCommandBufferBeginInfo beginInfo{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
    vkBeginCommandBuffer(commandBuffer, &beginInfo);

    // Sky/fog color — used for both clear and fog blending
    const float fogR = 0.56f, fogG = 0.70f, fogB = 0.81f;

    std::array<VkClearValue, 2> clearValues{};
    clearValues[0].color = {{fogR, fogG, fogB, 1.0f}};
    clearValues[1].depthStencil = {1.0f, 0};
    VkRenderPassBeginInfo renderInfo{};
    renderInfo.sType = VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO;
    renderInfo.renderPass = renderPass;
    renderInfo.framebuffer = framebuffers[imageIndex];
    renderInfo.renderArea.offset = {0, 0};
    renderInfo.renderArea.extent = swapchainExtent;
    renderInfo.clearValueCount = static_cast<uint32_t>(clearValues.size());
    renderInfo.pClearValues = clearValues.data();

    VkBuffer buffers[] = {dynamicStreams[currentFrame].buffer};
    VkDeviceSize offsets[] = {0};
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, buffers, offsets);

    VkViewport fullViewport{0.0f, 0.0f, float(swapchainExtent.width), float(swapchainExtent.height), 0.0f, 1.0f};
    VkRect2D fullScissor{{0, 0}, swapchainExtent};
    vkCmdSetViewport(commandBuffer, 0, 1, &fullViewport);
    vkCmdSetScissor(commandBuffer, 0, 1, &fullScissor);

    const float aspect = float(swapchainExtent.width) / float(std::max(1u, swapchainExtent.height));
    const Vec3 camPos = game.cameraPosition();
    const float wTime = game.getWorldTime();
    const VkShaderStageFlags allStages = VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT;

    // Helper to build push constant data
    auto makePushData = [&](const Mat4 &mvp, const Vec3 &pushCameraPos, bool reflectionClip) -> PushConstantData {
        PushConstantData pc{};
        pc.mvp = mvp;
        pc.cameraPosX = pushCameraPos.x;
        pc.cameraPosY = pushCameraPos.y;
        pc.cameraPosZ = pushCameraPos.z;
        pc.encodeGamma =
            swapchainImageFormat == VK_FORMAT_B8G8R8A8_SRGB || swapchainImageFormat == VK_FORMAT_R8G8B8A8_SRGB ? 0.f
                                                                                                               : 1.f;
        pc.fogR = fogR;
        pc.fogG = fogG;
        pc.fogB = fogB;
        pc.worldTime = wTime;
        pc.reflectionClipZ = MirrorFaceZ;
        pc.reflectionClipSide = game.reflectionClipSide();
        pc.reflectionClipEnabled = reflectionClip ? 1.0f : 0.0f;
        pc.shadowTransform = 0.0f;
        return pc;
    };

    Mat4 worldMvp = game.viewProjection(aspect);
    Mat4 reflectionMvp = worldMvp;
    Mat4 overlayMvp = Mat4::identity();

    PushConstantData worldPC = makePushData(worldMvp, camPos, false);
    PushConstantData reflectionPC = makePushData(reflectionMvp, camPos, true);
    PushConstantData overlayPC = makePushData(overlayMvp, camPos, false);

    VkClearValue farDepth{};
    farDepth.depthStencil = {1, 0};
    VkRenderPassBeginInfo sunInfo{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO};
    sunInfo.renderPass = shadows.pass;
    sunInfo.framebuffer = shadows.framebuffer;
    sunInfo.renderArea.extent = {ShadowMap::extent, ShadowMap::extent};
    sunInfo.clearValueCount = 1;
    sunInfo.pClearValues = &farDepth;
    vkCmdBeginRenderPass(commandBuffer, &sunInfo, VK_SUBPASS_CONTENTS_INLINE);
    VkViewport sunViewport{0, 0, float(ShadowMap::extent), float(ShadowMap::extent), 0, 1};
    vkCmdSetViewport(commandBuffer, 0, 1, &sunViewport);
    vkCmdSetScissor(commandBuffer, 0, 1, &sunInfo.renderArea);
    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, sunPipeline);
    auto sunPC = worldPC;
    sunPC.shadowTransform = 1;
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(sunPC), &sunPC);
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, &sceneryStream.buffer, offsets);
    // Conservative bounds in light space include off-camera objects which cast visible shadows.
    const Vec3 sun = Vec3{-.55f, .84f, .45f}.normalized();
    const Vec3 right = cross({0, 1, 0}, sun).normalized(), up = cross(sun, right);
    const Vec3 anchor{std::floor(camPos.x), std::floor(camPos.y), std::floor(camPos.z)};
    for (const auto &batch : sceneryBatches) {
        Vec3 half = (batch.box.hi - batch.box.lo) * .5f, center = batch.box.lo + half - anchor;
        auto outside = [&](Vec3 axis) {
            const float radius = std::abs(axis.x) * half.x + std::abs(axis.y) * half.y + std::abs(axis.z) * half.z;
            return std::abs(dot(center, axis)) > 56.f + radius;
        };
        if (!outside(right) && !outside(up))
            vkCmdDraw(commandBuffer, batch.count, 1, batch.first, 0);
    }
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, buffers, offsets);
    const uint32_t reflectedStart = triCount + lineCount + mirrorMaskTriCount + depthClearTriCount;
    vkCmdDraw(commandBuffer, mirrorTriCount, 1, reflectedStart + reflectionTriCount + reflectionLineCount, 0);
    // The reflection contains the full character. Undo the mirror transform for its shadow.
    sunPC.shadowTransform = 2;
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(sunPC), &sunPC);
    vkCmdDraw(commandBuffer, reflectionTriCount, 1, reflectedStart, 0);
    vkCmdEndRenderPass(commandBuffer);

    vkCmdBeginRenderPass(commandBuffer, &renderInfo, VK_SUBPASS_CONTENTS_INLINE);
    vkCmdSetViewport(commandBuffer, 0, 1, &fullViewport);
    vkCmdSetScissor(commandBuffer, 0, 1, &fullScissor);
    vkCmdBindDescriptorSets(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, pipelineLayout, 0, 1, &shadows.descriptor,
                            0, nullptr);
    uint32_t first = 0;
    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, trianglePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &worldPC);
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, &sceneryStream.buffer, offsets);
    for (const auto &batch : sceneryBatches)
        if (overlaps(batch.box.screen(worldMvp, swapchainExtent), fullScissor))
            vkCmdDraw(commandBuffer, batch.count, 1, batch.first, 0);
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, buffers, offsets);
    if (triCount > 0) {
        vkCmdDraw(commandBuffer, triCount, 1, first, 0);
    }
    first += triCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, linePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &worldPC);
    if (lineCount > 0) {
        vkCmdDraw(commandBuffer, lineCount, 1, first, 0);
    }
    first += lineCount;

    vkCmdSetScissor(commandBuffer, 0, 1, &mirrorScissor);

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, mirrorMaskPipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &worldPC);
    if (mirrorMaskTriCount > 0) {
        vkCmdDraw(commandBuffer, mirrorMaskTriCount, 1, first, 0);
    }
    first += mirrorMaskTriCount;

    // Clear the depth buffer in the mirror stencil region to far-plane (z≈1.0)
    // using a fullscreen clip-space quad with identity MVP.
    // This ensures reflected geometry (using reflected MVP) depth-tests against itself,
    // not against stale world-scene depth values.
    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, mirrorDepthClearPipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &overlayPC);
    if (depthClearTriCount > 0) {
        vkCmdDraw(commandBuffer, depthClearTriCount, 1, first, 0);
    }
    first += depthClearTriCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, reflectedTrianglePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &reflectionPC);
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, &sceneryStream.buffer, offsets);
    auto reflectedSceneryPC = reflectionPC;
    reflectedSceneryPC.reflectionClipEnabled = 2;
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(reflectedSceneryPC), &reflectedSceneryPC);
    if (mirrorScissor.extent.width && mirrorScissor.extent.height) {
        for (const auto &batch : sceneryBatches) {
            if (camPos.z >= MirrorFaceZ ? batch.box.hi.z < MirrorFaceZ : batch.box.lo.z > MirrorFaceZ)
                continue;
            if (overlaps(batch.box.mirrored().screen(worldMvp, swapchainExtent), mirrorScissor))
                vkCmdDraw(commandBuffer, batch.count, 1, batch.first, 0);
        }
    }
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(reflectionPC), &reflectionPC);
    vkCmdBindVertexBuffers(commandBuffer, 0, 1, buffers, offsets);
    if (reflectionTriCount > 0) {
        vkCmdDraw(commandBuffer, reflectionTriCount, 1, first, 0);
    }
    first += reflectionTriCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, reflectedLinePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &reflectionPC);
    if (reflectionLineCount > 0) {
        vkCmdDraw(commandBuffer, reflectionLineCount, 1, first, 0);
    }
    first += reflectionLineCount;

    vkCmdSetScissor(commandBuffer, 0, 1, &fullScissor);

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, trianglePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &worldPC);
    if (mirrorTriCount > 0) {
        vkCmdDraw(commandBuffer, mirrorTriCount, 1, first, 0);
    }
    first += mirrorTriCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, linePipeline);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &worldPC);
    if (mirrorLineCount > 0) {
        vkCmdDraw(commandBuffer, mirrorLineCount, 1, first, 0);
    }
    first += mirrorLineCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, hudTriangles);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &overlayPC);
    if (overlayTriCount > 0) {
        vkCmdDraw(commandBuffer, overlayTriCount, 1, first, 0);
    }
    first += overlayTriCount;

    vkCmdBindPipeline(commandBuffer, VK_PIPELINE_BIND_POINT_GRAPHICS, hudLines);
    vkCmdPushConstants(commandBuffer, pipelineLayout, allStages, 0, sizeof(PushConstantData), &overlayPC);
    if (overlayLineCount > 0) {
        vkCmdDraw(commandBuffer, overlayLineCount, 1, first, 0);
    }

    vkCmdEndRenderPass(commandBuffer);
    if (vkEndCommandBuffer(commandBuffer) != VK_SUCCESS) {
        throw std::runtime_error("vkEndCommandBuffer failed");
    }
}

void VulkanApp::uploadVertices(VertexStream &stream, const std::vector<Vertex> &all)
{
    if (all.size() > stream.capacity) {
        const size_t capacity = std::max(all.size(), stream.capacity * 2);
        destroyStream(stream);
        createBuffer(sizeof(Vertex) * capacity, VK_BUFFER_USAGE_VERTEX_BUFFER_BIT,
                     VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, stream.buffer,
                     stream.memory);
        stream.capacity = capacity;
    }
    void *data = nullptr;
    if (vkMapMemory(device, stream.memory, 0, sizeof(Vertex) * all.size(), 0, &data) != VK_SUCCESS)
        throw std::runtime_error("Could not map scene vertices");
    std::memcpy(data, all.data(), sizeof(Vertex) * all.size());
    vkUnmapMemory(device, stream.memory);
}

void VulkanApp::drawFrame()
{
    vkWaitForFences(device, 1, &inFlightFences[currentFrame], VK_TRUE, UINT64_MAX);
    uint32_t imageIndex = 0;
    VkResult result = vkAcquireNextImageKHR(device, swapchain, UINT64_MAX, imageAvailableSemaphores[currentFrame],
                                            VK_NULL_HANDLE, &imageIndex);
    if (result == VK_ERROR_OUT_OF_DATE_KHR) {
        recreateSwapchain();
        return;
    }
    if (result != VK_SUCCESS && result != VK_SUBOPTIMAL_KHR) {
        throw std::runtime_error("vkAcquireNextImageKHR failed");
    }

    const float aspect = float(swapchainExtent.width) / float(std::max(1u, swapchainExtent.height));
    game.buildWorldMeshes(triangles, lines);
    VkRect2D mirrorScissor = mirrorBounds.screen(game.viewProjection(aspect), swapchainExtent);
    game.buildReflectionMeshes(reflectionTriangles, reflectionLines);
    game.buildMirrorMask(mirrorMaskTriangles);
    game.buildMirrorMeshes(mirrorTriangles, mirrorLines);
    game.buildOverlay(overlayTriangles, overlayLines, aspect);

    depthClearTriangles.clear();
    if (!mirrorMaskTriangles.empty()) {
        // Fullscreen clip-space quad at z=0.9999 for clearing depth in the mirror stencil region.
        // With the identity MVP, these clip coords map directly: x,y cover full screen, z≈1.0 = far depth.
        const Vec3 dcCol{.56f, .70f, .81f};
        const Vec3 dcNrm{0.0f, 0.0f, 0.0f};
        depthClearTriangles.push_back({{-1.0f, -1.0f, 0.9999f}, dcCol, dcNrm});
        depthClearTriangles.push_back({{1.0f, -1.0f, 0.9999f}, dcCol, dcNrm});
        depthClearTriangles.push_back({{1.0f, 1.0f, 0.9999f}, dcCol, dcNrm});
        depthClearTriangles.push_back({{-1.0f, -1.0f, 0.9999f}, dcCol, dcNrm});
        depthClearTriangles.push_back({{1.0f, 1.0f, 0.9999f}, dcCol, dcNrm});
        depthClearTriangles.push_back({{-1.0f, 1.0f, 0.9999f}, dcCol, dcNrm});
    }

    frameVertices.clear();
    frameVertices.reserve(triangles.size() + lines.size() + reflectionTriangles.size() + reflectionLines.size() +
                          mirrorMaskTriangles.size() + depthClearTriangles.size() + mirrorTriangles.size() +
                          mirrorLines.size() + overlayTriangles.size() + overlayLines.size());
    frameVertices.insert(frameVertices.end(), triangles.begin(), triangles.end());
    frameVertices.insert(frameVertices.end(), lines.begin(), lines.end());
    frameVertices.insert(frameVertices.end(), mirrorMaskTriangles.begin(), mirrorMaskTriangles.end());
    frameVertices.insert(frameVertices.end(), depthClearTriangles.begin(), depthClearTriangles.end());
    frameVertices.insert(frameVertices.end(), reflectionTriangles.begin(), reflectionTriangles.end());
    frameVertices.insert(frameVertices.end(), reflectionLines.begin(), reflectionLines.end());
    frameVertices.insert(frameVertices.end(), mirrorTriangles.begin(), mirrorTriangles.end());
    frameVertices.insert(frameVertices.end(), mirrorLines.begin(), mirrorLines.end());
    frameVertices.insert(frameVertices.end(), overlayTriangles.begin(), overlayTriangles.end());
    frameVertices.insert(frameVertices.end(), overlayLines.begin(), overlayLines.end());
    uploadVertices(dynamicStreams[currentFrame], frameVertices);

    vkResetFences(device, 1, &inFlightFences[currentFrame]);
    vkResetCommandBuffer(commandBuffers[currentFrame], 0);
    recordCommandBuffer(
        commandBuffers[currentFrame], imageIndex, static_cast<uint32_t>(triangles.size()),
        static_cast<uint32_t>(lines.size()), static_cast<uint32_t>(reflectionTriangles.size()),
        static_cast<uint32_t>(reflectionLines.size()), static_cast<uint32_t>(mirrorMaskTriangles.size()),
        static_cast<uint32_t>(depthClearTriangles.size()), static_cast<uint32_t>(mirrorTriangles.size()),
        static_cast<uint32_t>(mirrorLines.size()), static_cast<uint32_t>(overlayTriangles.size()),
        static_cast<uint32_t>(overlayLines.size()), mirrorScissor);

    VkSemaphore waitSemaphores[] = {imageAvailableSemaphores[currentFrame]};
    VkPipelineStageFlags waitStages[] = {VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT};
    VkSemaphore signalSemaphores[] = {renderFinishedSemaphores[imageIndex]};
    VkSubmitInfo submitInfo{};
    submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submitInfo.waitSemaphoreCount = 1;
    submitInfo.pWaitSemaphores = waitSemaphores;
    submitInfo.pWaitDstStageMask = waitStages;
    submitInfo.commandBufferCount = 1;
    submitInfo.pCommandBuffers = &commandBuffers[currentFrame];
    submitInfo.signalSemaphoreCount = 1;
    submitInfo.pSignalSemaphores = signalSemaphores;
    if (vkQueueSubmit(graphicsQueue, 1, &submitInfo, inFlightFences[currentFrame]) != VK_SUCCESS) {
        throw std::runtime_error("vkQueueSubmit failed");
    }

    VkPresentInfoKHR presentInfo{};
    presentInfo.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR;
    presentInfo.waitSemaphoreCount = 1;
    presentInfo.pWaitSemaphores = signalSemaphores;
    presentInfo.swapchainCount = 1;
    presentInfo.pSwapchains = &swapchain;
    presentInfo.pImageIndices = &imageIndex;
    result = vkQueuePresentKHR(presentQueue, &presentInfo);
    if (result == VK_ERROR_OUT_OF_DATE_KHR || result == VK_SUBOPTIMAL_KHR || framebufferResized) {
        framebufferResized = false;
        recreateSwapchain();
    } else if (result != VK_SUCCESS) {
        throw std::runtime_error("vkQueuePresentKHR failed");
    }
    currentFrame = (currentFrame + 1) % MaxFramesInFlight;
}

} // namespace vws
