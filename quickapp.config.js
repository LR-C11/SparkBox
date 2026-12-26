/**
 * SuperBox Xiaomi Vela Build Configuration
 * Prevents QuickJS OutOfMemory on smart bands & watches by:
 *   1) Disabling inline base64 sourcemaps (saves ~100-160KB per page)
 *   2) Minifying JS bundles in both dev (AIoT-IDE) and release builds
 *   3) Compiling QuickJS bytecode (.jsc) to eliminate runtime JS parsing overhead
 * NOTE: Keep optimizeCssAttr: false for universal compatibility across all
 *       Xiaomi Vela bands, watches, and emulator runtimes (full CSS keys).
 */
const {rspack} = require("@rspack/core")

module.exports = {
  cli: {
    devtool: false,
    optimizeCssAttr: false,
    enableJsc: true
  },
  postHook(config) {
    config.devtool = false
    if (config.optimization) {
      config.optimization.minimize = true
      config.optimization.minimizer = [
        new rspack.SwcJsMinimizerRspackPlugin({
          minimizerOptions: {
            module: true,
            minify: true,
            mangle: true,
            compress: {
              drop_debugger: true,
              pure_funcs: ["console.debug"]
            }
          }
        })
      ]
    }
  }
}
