package com.demopick.pickleball.common.util;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.client.j2se.MatrixToImageWriter;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.EnumMap;
import java.util.Map;

public final class QrCodeGenerator {

    private QrCodeGenerator() {}

    public static String generateBase64QrDataUri(String content, int size) {
        if (content == null || content.isBlank()) {
            content = "DEMOPICK-TICKET";
        }
        int dimension = size > 0 ? size : 250;
        try {
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.CHARACTER_SET, StandardCharsets.UTF_8.name());
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.MARGIN, 1);

            QRCodeWriter writer = new QRCodeWriter();
            BitMatrix bitMatrix = writer.encode(content, BarcodeFormat.QR_CODE, dimension, dimension, hints);

            ByteArrayOutputStream pngOut = new ByteArrayOutputStream();
            MatrixToImageWriter.writeToStream(bitMatrix, "PNG", pngOut);
            String base64 = Base64.getEncoder().encodeToString(pngOut.toByteArray());
            return "data:image/png;base64," + base64;
        } catch (Exception ex) {
            return "data:image/png;base64,";
        }
    }
}
