import { useState } from "react";
import { Box, Typography } from "@mui/material";
import { BrokenImage } from "@mui/icons-material";

/**
 * A frame, or an "Image Unavailable" box when it cannot be loaded. Other props go to the <img>.
 * @param {object} props
 * @param {string} props.src
 * @param {string} [props.srcSet]
 * @param {string} [props.fallbackSrc] - Tried once when `src` (or the `srcSet` file picked instead) fails.
 * @param {string} props.alt
 * @param {object} [props.style]
 */
const FrameImage = ({ src, srcSet, fallbackSrc, alt, style, ...props }) => {
    const [failures, setFailures] = useState(0);
    const [prevSrc, setPrevSrc] = useState(src);

    if (src !== prevSrc) {
        setPrevSrc(src);
        setFailures(0);
    }

    const sources = [{ src, srcSet }];
    if (fallbackSrc) sources.push({ src: fallbackSrc });

    if (failures >= sources.length) {
        return (
            <Box
                sx={{
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: "action.disabledBackground",
                    color: "text.secondary",
                }}
            >
                <BrokenImage sx={{ fontSize: 40 }} />
                <Typography variant="body2">Image Unavailable</Typography>
            </Box>
        );
    }

    return <img {...sources[failures]} alt={alt} onError={() => setFailures((n) => n + 1)} style={style} {...props} />;
};

export default FrameImage;
