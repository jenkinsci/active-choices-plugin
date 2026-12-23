const path = require("path");

module.exports = (env, argv) => ({
    mode: "development",
    entry: {
        "UnoChoice": [
            path.join(__dirname, "src/main/js/UnoChoice.es6"),
        ],
        "Util": [
            path.join(__dirname, "src/main/js/Util.ts"),
        ],
    },
    output: {
        path: path.join(__dirname, "src/main/webapp/js"),
        iife: false,
    },
    devtool: argv.mode === "production" ? "source-map" : "eval-source-map",
    module: {
        rules: [
            {
                test: /\.ts$/,
                exclude: /node_modules/,
                use: [
                    {
                        loader: "babel-loader",
                        options: {
                            presets: [
                                ["@babel/preset-env", {
                                    targets: {
                                        ie: "11"
                                    }
                                }]
                            ]
                        }
                    },
                    "ts-loader"
                ]
            },
            {
                test: /\.es6$/,
                exclude: /node_modules/,
                use: [
                    {
                        loader: "babel-loader",
                        options: {
                            presets: [
                                ["@babel/preset-env", {
                                    targets: {
                                        ie: "11"
                                    }
                                }]
                            ]
                        }
                    }
                ]
            },
        ],
    },
    externals: {
        jquery: 'jQuery'
    }
});
