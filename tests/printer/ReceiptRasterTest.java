import cn.jystudio.bluetooth.escpos.command.sdk.PrintPicture;
import java.util.Arrays;
import java.util.Random;

// Compile with the patched PrintPicture.java and the Android SDK's android.jar.
// No emulator or printer is needed. The input is the bitmap after thresholding.
public class ReceiptRasterTest {
    private static final int WIDTH = 576;

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }

    private static int word(byte[] data, int pos) {
        return (data[pos] & 255) | ((data[pos + 1] & 255) << 8);
    }

    static void verify(byte[] pixels, int width, int mode) {
        byte[] data = PrintPicture.eachLinePixToCmd(pixels, width, mode);
        int height = pixels.length / width;
        boolean bands = width == WIDTH && mode == 0;
        byte[] decoded = new byte[pixels.length];
        int y = 0, count = 0;
        for (int pos = 0; pos < data.length; count++) {
            check(data[pos] == 29 && data[pos + 1] == 'v' && data[pos + 2] == '0'
                    && data[pos + 3] == mode, "unexpected ESC/POS command");
            int stride = word(data, pos + 4);
            int rows = word(data, pos + 6);
            check(rows > 0 && rows <= (bands ? 96 : 1), "invalid band height");
            check(stride == width / 8 || (bands && stride == 1), "unexpected line width");
            pos += 8;
            for (int r = 0; r < rows; r++, y++) {
                for (int x = 0; x < stride; x++) {
                    int value = data[pos++] & 255;
                    if (stride == 1) check(value == 0, "non-white short row");
                    for (int bit = 0; bit < 8; bit++) {
                        decoded[y * width + x * 8 + bit] = (byte) ((value >> (7 - bit)) & 1);
                    }
                }
            }
        }
        check(y == height && Arrays.equals(pixels, decoded), "pixel or spacing mismatch");
        int oldSize = height * (8 + width / 8);
        if (bands && height >= 96) check(count < height && data.length < oldSize, "no batching");
        if (!bands) check(count == height && data.length == oldSize, "legacy format changed");
        if (height == 2000) {
            System.out.printf("%d rows: %d commands, %d bytes (previously %d)%n", height, count, data.length, oldSize);
        }
    }

    public static void main(String[] args) {
        Random random = new Random(811);
        for (int h : new int[]{1, 23, 24, 25, 95, 96, 97, 192, 193, 2000, 4097}) {
            byte[] pixels = new byte[h * WIDTH];
            for (int i = 0; i < pixels.length; i++) pixels[i] = (byte) random.nextInt(2);
            verify(pixels, WIDTH, 0);
            if (h == 2000) {
                Arrays.fill(pixels, 1580 * WIDTH, 1700 * WIDTH, (byte) 0);
                Arrays.fill(pixels, 1850 * WIDTH, pixels.length, (byte) 0);
                verify(pixels, WIDTH, 0);
            }
            Arrays.fill(pixels, (byte) 0);
            verify(pixels, WIDTH, 0);
            pixels[WIDTH - 1] = pixels[pixels.length - 1] = 1;
            verify(pixels, WIDTH, 0);
        }
        verify(new byte[384 * 300], 384, 0);
        verify(new byte[WIDTH * 100], WIDTH, 1);
        System.out.println("All raster checks passed");
    }
}
