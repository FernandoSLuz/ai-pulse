package com.aipulse.mobile;

/** Opt-in quality probe. A wrong answer fails independently of the size guard. */
public final class LocalModelTest {
    public static void main(String[] args) {
        try {
            LocalModel.ask(args[0], args[1], "1 2 3 4 5 6 7 8 9 ".repeat(290));
            throw new AssertionError("Context overflow accepted");
        } catch (IllegalStateException expected) {
            if (!expected.getMessage().contains("Context full")) throw expected;
        }
        System.out.println("JNI context guard OK");
        String answer = LocalModel.ask(args[0], args[1],
            "Pontuacoes Azul 72 e Verde 68. Qual teve mais pontos? Responda somente o nome");
        if (!answer.trim().matches("(?i)Azul[.!]?")) throw new AssertionError("Wrong answer or incorrect format (name only)");
        System.out.println("JNI Portuguese ranking OK");
    }
}
