cmake_minimum_required(VERSION 3.21)
project(Wildlands LANGUAGES NONE)

# Keep the existing CMake entry point usable for the browser edition.
find_program(NPM npm REQUIRED)
add_custom_target(wildlands ALL
    COMMAND "${NPM}" run build
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
    COMMENT "Bundling Wildlands into dist (run npm ci first)")
enable_testing()
add_test(NAME gameplay COMMAND "${NPM}" test WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")
